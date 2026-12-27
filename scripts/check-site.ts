/**
 * Walks through a deployed PAPILLON as a visitor would, with real Sarvam calls:
 *   npm run check:site -- https://example.vercel.app [hi-IN, bn-IN, mr-IN, te-IN or ta-IN]
 * Photo, live plan, question read aloud, answers, receipt, erase. Costs about one rupee.
 * Against an https address it also writes docs/LIVE_CHECK.md, or docs/LIVE_CHECK.hi.md for Hindi, and so on.
 * A Vercel share link works too, for a deployment that is not public.
 */
import { readFile, writeFile } from "node:fs/promises";
import type { PlanLine } from "@/app/api/runs/route";
import type { AppState } from "@/lib/client";
import { fillBlank, findBlanks, type Action, type Run } from "@/lib/domain";
import { spokenText, type AnswerResult } from "@/lib/engine/engine";
import { lostReference, passesOnNews } from "@/lib/facts";
import { isWrittenIn, LANGUAGES, readLanguage, usesScript, type LanguageCode } from "@/lib/languages";
import { toRawAction } from "@/lib/planner";

/** What the visitor says, in each language. */
const SCRIPT: Record<LanguageCode, { request: string; doubt: string; yes: string; change: (action: Action) => string }> = {
  "en-IN": {
    request: "Help me deal with this document.",
    doubt: "Hmm, maybe later",
    yes: "Yes, do it",
    change: ({ tool }) =>
      tool === "create_event" ? "Make it 6 pm" : tool === "draft_reply" ? "Make the subject shorter" : "Make the title shorter",
  },
  "hi-IN": {
    request: "इस काग़ज़ को निपटाने में मेरी मदद करो।",
    doubt: "हम्म, शायद बाद में",
    yes: "हाँ, कर दो",
    change: ({ tool }) =>
      tool === "create_event" ? "इसे शाम छह बजे कर दो" : tool === "draft_reply" ? "विषय छोटा कर दो" : "शीर्षक छोटा कर दो",
  },
  "bn-IN": {
    request: "এই কাগজটা সামলাতে আমাকে সাহায্য করো।",
    doubt: "হুম, হয়তো পরে",
    yes: "হ্যাঁ, করে দাও",
    change: ({ tool }) =>
      tool === "create_event" ? "এটা সন্ধ্যা ছটায় করো" : tool === "draft_reply" ? "বিষয়টা ছোট করো" : "শিরোনামটা ছোট করো",
  },
  "mr-IN": {
    request: "हा कागद मार्गी लावायला मला मदत कर.",
    doubt: "हम्म, कदाचित नंतर",
    yes: "हो, करा",
    change: ({ tool }) =>
      tool === "create_event" ? "हे संध्याकाळी सहा वाजता करा" : tool === "draft_reply" ? "विषय छोटा करा" : "शीर्षक छोटं करा",
  },
  "te-IN": {
    request: "ఈ కాగితం సంగతి చూడటానికి నాకు సాయం చేయి.",
    doubt: "ఉమ్, బహుశా తర్వాత",
    yes: "అవును, చేయండి",
    change: ({ tool }) =>
      tool === "create_event" ? "దీన్ని సాయంత్రం ఆరు గంటలకు పెట్టండి" : tool === "draft_reply" ? "విషయాన్ని చిన్నగా చేయండి" : "శీర్షికను చిన్నగా చేయండి",
  },
  "ta-IN": {
    request: "இந்தக் காகிதத்தைக் கையாள எனக்கு உதவி செய்.",
    doubt: "ம்ம், ஒருவேளை பிறகு",
    yes: "ஆமாம், செய்யுங்கள்",
    change: ({ tool }) =>
      tool === "create_event" ? "இதை மாலை ஆறு மணிக்கு வையுங்கள்" : tool === "draft_reply" ? "சப்ஜெக்ட்டைச் சுருக்குங்கள்" : "தலைப்பைச் சுருக்குங்கள்",
  },
};

const site = process.argv[2] ? new URL(process.argv[2]) : null;
if (!site) throw new Error("Usage: npm run check:site -- https://your-site [language code]");
const language = readLanguage(process.argv[3]);
const script = SCRIPT[language];

interface Line {
  step: string;
  product: string;
  passed: boolean;
  ms: number;
  detail: string;
}
const lines: Line[] = [];
const cookies = new Map<string, string>();
const keepCookies = (response: Response) => {
  for (const cookie of response.headers.getSetCookie()) {
    const [name, ...value] = cookie.split(";")[0]!.split("=");
    if (name) cookies.set(name, value.join("="));
  }
};

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(new URL(path, site!), {
    ...init,
    headers: { ...init.headers, cookie: [...cookies].map((pair) => pair.join("=")).join("; ") },
    signal: AbortSignal.timeout(120_000),
  });
  keepCookies(response);
  if (!response.ok) throw new Error(`HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
  return response;
}

const post = (body: unknown = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const upload = (name: string, file: File): RequestInit => {
  const form = new FormData();
  form.append("language", language);
  form.append(name, file);
  return { method: "POST", body: form };
};

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** Runs one step. The walk stops when a step fails that later ones depend on. */
async function step<T>(name: string, product: string, work: () => Promise<{ value: T; detail: string }>): Promise<T> {
  const start = performance.now();
  const log = (passed: boolean, detail: string) => {
    const line = { step: name, product, passed, ms: Math.round(performance.now() - start), detail };
    lines.push(line);
    console.log(`${passed ? "PASS" : "FAIL"} ${name} (${line.ms} ms): ${detail}`);
  };
  try {
    const { value, detail } = await work();
    log(true, detail);
    return value;
  } catch (error) {
    log(false, error instanceof Error ? error.message : String(error));
    throw error;
  }
}

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** Share of the spoken words that came back, in any order. */
function recall(spoken: string, heard: string): number {
  const left = words(heard);
  const found = words(spoken).filter((word) => {
    const index = left.indexOf(word);
    if (index >= 0) left.splice(index, 1);
    return index >= 0;
  });
  return Math.round((100 * found.length) / words(spoken).length);
}

async function walk() {
  // A share link sets a cookie on its first, redirected answer.
  if (site!.search) keepCookies(await fetch(site!, { redirect: "manual" }));
  await step("Site is live", "none", async () => {
    const state = (await (await call("/api/state")).json()) as AppState;
    expect(!state.liveAgainAt, `today's budget is used up until ${state.liveAgainAt}`);
    expect(state.live, "the server has no Sarvam key");
    return { value: null, detail: "database and key are set up" };
  });

  const text = await step("Read the sample bill", "Document AI", async () => {
    const bill = new File([await readFile("public/sample-bill.jpg")], "bill.jpg", { type: "image/jpeg" });
    const { text } = (await (await call("/api/documents", upload("file", bill))).json()) as { text: string };
    const missing = ["Northlight", "84.20", "NL-84213"].filter((fact) => !text.includes(fact));
    if (missing.length > 0) throw new Error(`not read: ${missing.join(", ")}. Text: ${text}`);
    return { value: text, detail: `${text.length} characters, with the sender, amount and reference` };
  });

  const run = await step("Plan, shown while it is written", "Sarvam 105B", async () => {
    const start = performance.now();
    const response = await call(
      "/api/runs",
      post({ intention: script.request, document: { name: "sample bill", text }, language, timeZone: "Europe/Paris" }),
    );
    let updates = 0;
    let first = 0;
    let buffer = "";
    const decoder = new TextDecoder();
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(chunk, { stream: true });
      const complete = buffer.split("\n");
      buffer = complete.pop() ?? "";
      for (const line of complete.map((raw) => JSON.parse(raw) as PlanLine)) {
        if (line.type === "error") throw new Error(line.error);
        if (line.type === "run") {
          const task = line.run.tasks.find((candidate) => candidate.id === line.run.currentTaskId)!;
          console.log(JSON.stringify(line.run.tasks, null, 2));
          const spoken = line.run.tasks.map((item) => `${item.title} ${item.reason}`).join(" ");
          expect(isWrittenIn(language, spoken), `not written in ${LANGUAGES[language].name}: ${spoken.slice(0, 120)}`);
          const letter = line.run.tasks.map((item) => toRawAction(item.action)).find((item) => passesOnNews(item, text, script.request));
          expect(!letter, `the letter says that something has not arrived: ${letter?.body}`);
          return {
            value: line.run,
            detail: `${line.run.tasks.length} tasks, ${updates} live updates, first after ${first} ms. First move: ${task.title} (${task.action.tool})`,
          };
        }
        first ||= Math.round(performance.now() - start);
        updates += 1;
      }
    }
    throw new Error("the stream ended without a plan");
  });

  const task = run.tasks.find((candidate) => candidate.id === run.currentTaskId)!;
  // Stands in for the user, who fills in what only they know.
  const action = findBlanks(task.action).reduce((filled, blank) => fillBlank(filled, blank, "Sam Rivers"), task.action);
  const reply = async (words: string) =>
    (await (await call(`/api/runs/${run.id}/reply`, post({ taskId: task.id, action, words }))).json()) as AnswerResult;

  const question = await step("Ask the question aloud", "Bulbul v4 Flash", async () => {
    const audio = await (await call(`/api/runs/${run.id}/speech`, post())).arrayBuffer();
    expect(audio.byteLength > 1000, `only ${audio.byteLength} bytes`);
    return { value: audio, detail: `${audio.byteLength} bytes of MP3` };
  });

  await step("Hear it again", "Saaras v4", async () => {
    const speech = new File([question], "speech.mp3", { type: "audio/mpeg" });
    const { transcript } = (await (await call("/api/transcribe", upload("audio", speech))).json()) as { transcript: string };
    const share = recall(spokenText(run) ?? "", transcript);
    expect(share >= 70, `only ${share}% of the words: ${transcript}`);
    return { value: null, detail: `${share}% of the words came back. Synthetic voice, not a real speaker` };
  }).catch(() => undefined);

  /** In another language, Mayura translates the answer so that Prism can check both. */
  const judge = language === "en-IN" ? "Sarvam Prism" : "Mayura, Sarvam Prism";

  await step(`Answer "${script.doubt}"`, judge, async () => {
    const result = await reply(script.doubt);
    expect(result.kind !== "approved", "a doubtful answer was executed");
    return { value: null, detail: `nothing executed (${result.kind})` };
  }).catch(() => undefined);

  const pending = async () => ((await (await call(`/api/runs/${run.id}`)).json()) as { run: Run }).run;
  if ((await pending()).currentTaskId !== task.id) throw new Error("the doubtful answer moved the run on");

  await step(`Answer "${script.change(action)}"`, `${judge}, Sarvam 105B`, async () => {
    const result = await reply(script.change(action));
    expect(result.kind === "changed", `understood as ${result.kind}`);
    expect((await pending()).state === "APPROVAL", "the change was executed without a new approval");
    const wanted = action.tool === "create_event" ? "startLocal" : action.tool === "draft_reply" ? "subject" : "title";
    const [old, changed] = [action, result.action].map((version) => JSON.stringify((version as Record<string, unknown>)[wanted]));
    expect(old !== changed, `${wanted} is still ${old}`);
    expect(wanted !== "subject" || changed!.length < old!.length, `the subject ${old} is not shorter: ${changed}`);
    expect(!usesScript(language, old!) || usesScript(language, changed!), `${wanted} ${old} changed its language: ${changed}`);
    const lost = lostReference(toRawAction(action), toRawAction(result.action));
    expect(!lost, `${lost} is no longer in the action: ${wanted} is now ${changed}`);
    return { value: null, detail: `offered back for approval: ${wanted} ${old} is now ${changed}` };
  }).catch(() => undefined);

  const done = await step(`Answer "${script.yes}"`, judge, async () => {
    const result = await reply(script.yes);
    expect(result.kind === "approved", `understood as ${result.kind}`);
    const { approval, evidence } = result.run.receipts.at(-1) ?? {};
    // A focus sprint starts here and only earns its receipt when the user has finished it.
    if (action.tool === "focus_sprint") return { value: result.run, detail: "sprint started" };
    expect(evidence && evidence.checks.every((check) => check.passed), "the result was not verified");
    const sure = approval?.method === "voice" ? `${Math.round(approval.probability * 100)}% sure, ` : "";
    return { value: result.run, detail: `${sure}executed, ${evidence.checks.length} checks passed` };
  });

  await step("Read the receipt aloud", "Bulbul v4 Flash", async () => {
    const audio = await (await call(`/api/runs/${done.id}/speech`, post())).arrayBuffer();
    expect(audio.byteLength > 1000, `only ${audio.byteLength} bytes`);
    return { value: null, detail: `${audio.byteLength} bytes of MP3` };
  });
}

async function main() {
  await walk().catch(() => undefined);
  await step("Erase everything", "none", async () => {
    await call("/api/state", { method: "DELETE" });
    const state = (await (await call("/api/state")).json()) as AppState;
    expect(state.receipts.length + state.held.length === 0, "something was left behind");
    return { value: null, detail: "nothing left for this visitor" };
  }).catch(() => undefined);

  const passed = lines.filter((line) => line.passed).length;
  console.log(`${passed} of ${lines.length} steps passed.`);
  if (site!.protocol === "https:") {
    const cell = (value: string) => value.replaceAll("|", "\\|").replaceAll("\n", " ");
    const { name, html } = LANGUAGES[language];
    const file = language === "en-IN" ? "docs/LIVE_CHECK.md" : `docs/LIVE_CHECK.${html}.md`;
    await writeFile(
      file,
      `# Live check in ${name}

${passed} of ${lines.length} steps passed on ${new Date().toISOString()} at ${site!.origin}.
This file is generated by \`npm run check:site\`. Do not edit the numbers by hand.

One visit to the public site, with real Sarvam calls and the invented sample bill. Times include the network.

| Step | Sarvam product | Result | Time | Detail |
| --- | --- | --- | --- | --- |
${lines.map((line) => `| ${cell(line.step)} | ${line.product} | ${line.passed ? "passed" : "failed"} | ${line.ms} ms | ${cell(line.detail)} |`).join("\n")}
`,
    );
    console.log(`${file} written.`);
  }
  process.exitCode = passed === lines.length ? 0 : 1;
}

void main();
