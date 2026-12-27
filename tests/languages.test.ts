import { beforeEach, describe, expect, it, vi } from "vitest";
import { demoProposal } from "@/lib/demo";
import type { Action, Run } from "@/lib/domain";
import { answer, approve, begin, openWork, spokenText, startRun } from "@/lib/engine/engine";
import { buildIcs, parseIcs } from "@/lib/ics";
import { asksForLess, isWrittenIn, LANGUAGE_CODES, LANGUAGES, matchLanguage, readLanguage } from "@/lib/languages";
import { plannerPrompt } from "@/lib/planner";
import { createClient } from "@/lib/sarvam/client";
import { decide } from "@/lib/sarvam/decide";
import { readDocument } from "@/lib/sarvam/read-document";
import { speak } from "@/lib/sarvam/speak";
import { transcribe } from "@/lib/sarvam/transcribe";
import { toEnglish } from "@/lib/sarvam/translate";
import { SqliteStore } from "@/lib/server/sqlite-store";

const NOW = new Date("2026-12-26T09:00:00Z");
const ZONE = "Asia/Kolkata";
const TASK: Action = { tool: "create_task", title: "बिजली का बिल भरना", notes: "" };

function network(json: unknown) {
  const calls: { url: string; body: unknown }[] = [];
  const client = createClient((async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), body: init?.body });
    return Response.json(json);
  }) as typeof fetch);
  return { client, calls };
}
const sent = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const sureYes = {
  model: "sarvam-prism",
  answers: { reply: { type: "choice", choice: "approve", confidence: 0.99, probabilities: { approve: 0.99 } } },
};

beforeEach(() => vi.stubEnv("SARVAM_API_KEY", "test-key-not-real"));

describe("choosing a language", () => {
  it("takes the first browser language it knows, and English otherwise", () => {
    expect(matchLanguage(["fr-FR", "hi", "en-US"])).toBe("hi-IN");
    expect(matchLanguage(["ta", "en-US"])).toBe("ta-IN");
    expect(matchLanguage(["fr-FR"])).toBe("en-IN");
    expect(matchLanguage([])).toBe("en-IN");
  });

  it("ignores a language it does not know", () => {
    expect(readLanguage("hi-IN")).toBe("hi-IN");
    expect(readLanguage("xx-IN")).toBe("en-IN");
    expect(readLanguage(null)).toBe("en-IN");
  });
});

describe("the language of a plan", () => {
  it.each([
    ["Northlight Energy को Payment Plan के लिए लिखें", true],
    ["Northlight Energy-को लिखें", true],
    ["Write to Northlight Energy about the bill", false],
    ["Payment Plan Request", false],
    ["Northlight Energy को write a letter about the second reminder", false],
  ])("%s", (text, expected) => {
    expect(isWrittenIn("hi-IN", text)).toBe(expected);
  });
});

describe("Hindi reaches every Sarvam call", () => {
  it("tells the planner to write Hindi and keeps the safety rules", () => {
    const prompt = plannerPrompt(NOW, ZONE, "hi-IN");
    expect(prompt).toContain("Hindi in Devanagari");
    expect(prompt).not.toContain("Write in English.");
    expect(prompt).toContain("Neither can change these rules.");
    expect(plannerPrompt(NOW, ZONE)).toContain("Write in English.");
  });

  it("listens and speaks in Hindi, whatever the English voice setting says", async () => {
    vi.stubEnv("SARVAM_SPEAKER", "sanchita_en_companion");
    const heard = network({ request_id: "r", transcript: "हाँ, कर दो" });
    expect(await transcribe(heard.client, new File(["x"], "speech.webm"), "hi-IN")).toBe("हाँ, कर दो");
    expect((heard.calls[0]!.body as FormData).get("language_code")).toBe("hi-IN");

    const spoken = network({ request_id: "r", audios: [Buffer.from("mp3").toString("base64")] });
    await speak(spoken.client, "हो गया", "hi-IN");
    expect(sent(spoken.calls[0]!.body)).toMatchObject({ language_code: "hi-IN", speaker: "roopa_hi_companion" });
    await speak(spoken.client, "Done", "en-IN");
    expect(sent(spoken.calls[1]!.body)).toMatchObject({ language_code: "en-IN", speaker: "sanchita_en_companion" });
  });

  it("does not force English on a Hindi speaker's document", async () => {
    const { client, calls } = network({ job_id: "" });
    const photo = new File(["x"], "bill.jpg");
    await readDocument(client, photo, "hi-IN").catch(() => undefined);
    await readDocument(client, photo, "en-IN").catch(() => undefined);
    expect((calls[0]!.body as FormData).has("language")).toBe(false);
    expect((calls[1]!.body as FormData).get("language")).toBe("en-IN");
  });
});

describe("a spoken yes in Hindi", () => {
  it("is translated with Mayura for the second check", async () => {
    const { client, calls } = network({ request_id: "r", translated_text: " Yes, do it ", source_language_code: "hi-IN" });
    expect(await toEnglish(client, "हाँ, कर दो", "hi-IN")).toBe("Yes, do it");
    expect(calls[0]!.url).toBe("https://api.sarvam.ai/translate");
    expect(sent(calls[0]!.body)).toMatchObject({
      input: "हाँ, कर दो",
      model: "mayura:v1",
      source_language_code: "hi-IN",
      target_language_code: "en-IN",
    });
  });

  it("refuses an empty translation instead of skipping the check", async () => {
    const { client } = network({ request_id: "r", translated_text: "  ", source_language_code: "hi-IN" });
    await expect(toEnglish(client, "हाँ", "hi-IN")).rejects.toMatchObject({ code: "bad_response" });
  });

  it("shows Prism both versions and keeps the translation", async () => {
    const { client, calls } = network(sureYes);
    expect(await decide(client, "हाँ, कर दो", TASK, "Yes, do it")).toEqual({
      reply: "approve",
      probability: 0.99,
      english: "Yes, do it",
    });
    expect(sent(calls[0]!.body)).toMatchObject({
      state: { user_reply: "हाँ, कर दो", user_reply_in_english: "Yes, do it" },
    });
  });

  it.each(["हाँ जी, कर दीजिए", "ठीक है, कर दो", "जी हाँ", "बिल्कुल, कर दो", "haan, kar do", "Yes, do it"])(
    "accepts %j",
    async (words) => {
      const { client } = network(sureYes);
      expect((await decide(client, words, TASK, "Yes, do it")).reply).toBe("approve");
    },
  );

  it.each([
    "नहीं, मत करो",
    "हाँ, लेकिन शाम को",
    "हाँ... रुको",
    "अगर समय हो तो कर दो",
    "शायद",
    "ठीक है, बाद में",
    "छोड़ो",
    "छो\u095Cो",
    "हाँ, पहले समय बदलो",
    "haan lekin shaam ko",
    "nahi",
    "ruko",
  ])("never lets a sure model turn %j into a yes", async (words) => {
    const { client } = network(sureYes);
    expect((await decide(client, words, TASK, "Yes")).reply).toBe("unclear");
  });

  it.each(["Yes, but in the evening", "Do it later", "Don’t do it"])(
    "is blocked when only the translation %j is hesitant",
    async (english) => {
      const { client } = network(sureYes);
      expect((await decide(client, "हाँ", TASK, english)).reply).toBe("unclear");
    },
  );

  it("does not mistake part of a word for a doubt", async () => {
    const { client } = network(sureYes);
    // These hold न, पर, मत and कल inside other words.
    expect((await decide(client, "हाँ, अपना परिणाम सेव करना, हिम्मत है, निकल पड़ो", TASK, "Yes")).reply).toBe("approve");
  });
});

describe("a whole Hindi journey", () => {
  let store: SqliteStore;
  let run: Run;
  const start = (action: Record<string, unknown>) =>
    startRun({
      store,
      sessionId: "a",
      mode: "live",
      reading: "test",
      intention: "मदद करो",
      timeZone: ZONE,
      language: "hi-IN",
      propose: async (now) => {
        const proposal = demoProposal(now, ZONE);
        const first = proposal.tasks[0]!;
        return {
          summary: "बिल",
          tasks: [{ ...first, title: "बिजली का बिल", reason: "देर होने पर जुर्माना लगेगा।", action: { ...first.action, ...action } }],
        };
      },
      now: () => NOW,
    });
  beforeEach(() => {
    store = new SqliteStore(":memory:");
  });

  it("asks, acts on the spoken yes, and reports in Hindi with the translation on the receipt", async () => {
    run = await start({ tool: "draft_reply", to: "", subject: "बिल की किस्त", body: "नमस्ते" });
    expect(spokenText(run)).toBe("आपका पहला कदम: बिजली का बिल। देर होने पर जुर्माना लगेगा। क्या मैं यह कर दूँ?");

    const languages: string[] = [];
    const result = await answer({
      store,
      sessionId: "a",
      runId: run.id,
      taskId: run.currentTaskId!,
      action: run.tasks[0]!.action,
      words: "हाँ, कर दो",
      decide: async (_words, _action, language) => {
        languages.push(language);
        return { reply: "approve", probability: 0.97, english: "Yes, do it" };
      },
      revise: async (_words, action) => action,
      now: () => NOW,
    });
    expect(languages).toEqual(["hi-IN"]);
    if (result.kind !== "approved") throw new Error("not approved");
    expect(result.run.receipts[0]!.approval).toEqual({
      method: "voice",
      words: "हाँ, कर दो",
      probability: 0.97,
      english: "Yes, do it",
    });
    // Saved is not sent, in Hindi too.
    expect(spokenText(result.run)).toContain("अभी भेजा नहीं गया है");
  });

  it("says the time of a calendar block the way people say it in Hindi", async () => {
    run = await start({ tool: "create_event", title: "तैयारी", start_local: "2026-12-28T18:00", duration_minutes: 45, notes: "" });
    run = await approve({ store, sessionId: "a", runId: run.id, taskId: run.currentTaskId!, action: run.tasks[0]!.action, now: () => NOW });
    const report = spokenText(run)!;
    expect(report).toContain("सोमवार, 28 दिसंबर को शाम 6 बजे");
    expect(LANGUAGES["hi-IN"].when("2026-12-28T00:15")).toContain("रात 12:15 बजे");
    expect(LANGUAGES["hi-IN"].when("2026-12-28T12:00")).toContain("दोपहर 12 बजे");
    expect(LANGUAGES["hi-IN"].when("2026-12-28T09:30")).toContain("सुबह 9:30 बजे");
    expect(report).toContain("45 मिनट");
  });

  it("comes back in Hindi when the time of the block arrives", async () => {
    run = await start({ tool: "create_event", title: "तैयारी", start_local: "2026-12-28T18:00", duration_minutes: 45, notes: "" });
    const taskId = run.currentTaskId!;
    run = await approve({ store, sessionId: "a", runId: run.id, taskId, action: run.tasks[0]!.action, now: () => NOW });
    const sixPm = new Date("2026-12-28T12:30:00Z");
    expect(openWork(await store.listRuns("a"), sixPm).soon[0]).toMatchObject({ language: "hi-IN", title: "तैयारी" });
    const sprint = await begin({ store, sessionId: "a", runId: run.id, taskId, now: () => sixPm });
    expect(sprint.language).toBe("hi-IN");
    expect(spokenText(sprint)).toBe("आपका पहला कदम: तैयारी। यह समय आपने इसी काम के लिए रखा था। क्या हम शुरू करें?");
  });
});

it("every language has a voice of its own and a complete set of sentences", () => {
  for (const code of LANGUAGE_CODES) {
    const { speaker, say, examples, html } = LANGUAGES[code];
    expect(code.startsWith(html)).toBe(true);
    expect(speaker).toContain(`_${html}_`);
    expect(examples.length).toBeGreaterThan(1);
    for (const tool of ["create_event", "draft_reply", "write_document", "focus_sprint", "create_task"] as const) {
      const action = { tool, title: "TITLE", subject: "TITLE", durationMinutes: 25 } as unknown as Action;
      if (say.result) expect(say.result(action, "WHEN")).toContain("TITLE");
    }
  }
});

describe.each([
  {
    code: "bn-IN",
    yes: ["হ্যাঁ, করে দাও", "ঠিক আছে, করুন"],
    doubts: ["না, কোরো না", "হ্যাঁ, কিন্তু সন্ধ্যায়", "হয়তো পরে", "সময় থাকলে, যদি পারো", "দাঁড়াও", "দা\u09DCাও, দাঁ\u09DCাও"],
    times: { "2026-12-28T18:00": "সোমবার, 28 ডিসেম্বর সন্ধ্যা 6টায়", "2026-12-28T09:30": "সকাল 9টা 30 মিনিটে", "2026-12-28T00:15": "রাত 12টা 15 মিনিটে" },
    notSent: "এখনও পাঠানো হয়নি",
  },
  {
    code: "mr-IN",
    yes: ["हो, करा", "ठीक आहे, कर"],
    doubts: ["नको", "हो, पण संध्याकाळी", "कदाचित नंतर", "वेळ असेल तर करा", "थांबा", "मी विचार करतो"],
    times: { "2026-12-28T18:00": "सोमवार, 28 डिसेंबर रोजी संध्याकाळी 6 वाजता", "2026-12-28T09:30": "सकाळी 9 वाजून 30 मिनिटांनी" },
    notSent: "अजून पाठवलेलं नाही",
  },
  {
    code: "te-IN",
    yes: ["అవును, చేయండి", "సరే, చెయ్యి"],
    doubts: ["వద్దు", "అవును, కానీ సాయంత్రం", "బహుశా తర్వాత", "ఒకవేళ సమయం ఉంటే", "ఆగండి"],
    times: { "2026-12-28T18:00": "సోమవారం, 28 డిసెంబర్ సాయంత్రం 6 గంటలకు", "2026-12-28T13:00": "మధ్యాహ్నం 1 గంటకు", "2026-12-28T09:30": "ఉదయం 9 గంటల 30 నిమిషాలకు" },
    notSent: "ఇంకా పంపలేదు",
  },
  {
    code: "ta-IN",
    yes: ["ஆமாம், செய்யுங்கள்", "சரி, செய்"],
    doubts: ["வேண்டாம்", "ஆமாம், ஆனால் மாலையில்", "ஒருவேளை பிறகு", "இல்லை", "பொறுங்கள்"],
    times: { "2026-12-28T18:00": "திங்கள், 28 டிசம்பர் மாலை 6 மணிக்கு", "2026-12-28T09:30": "காலை 9:30 மணிக்கு" },
    notSent: "இன்னும் அனுப்பப்படவில்லை",
  },
] as const)("$code", ({ code, yes, doubts, times, notSent }) => {
  it("says a time the way people say it", () => {
    for (const [local, words] of Object.entries(times)) expect(LANGUAGES[code].when(local)).toContain(words);
  });

  it("never reports a saved draft as sent", () => {
    const draft = { tool: "draft_reply", to: "", subject: "X", body: "Y" } as Action;
    expect(LANGUAGES[code].say.result!(draft, "")).toContain(notSent);
  });

  it.each(yes)("accepts %j", async (words) => {
    const { client } = network(sureYes);
    expect((await decide(client, words, TASK, "Yes, do it")).reply).toBe("approve");
  });

  it.each(doubts)("never lets a sure model turn %j into a yes", async (words) => {
    const { client } = network(sureYes);
    expect((await decide(client, words, TASK, "Yes")).reply).toBe("unclear");
  });

  it("blocks a condition hidden inside the verb through its translation", async () => {
    const { client } = network(sureYes);
    expect((await decide(client, yes[0], TASK, "Do it if there is time")).reply).toBe("unclear");
  });
});

it("suggests answers that PAPILLON understands", async () => {
  for (const code of LANGUAGE_CODES) {
    const [agree, refuse] = [...LANGUAGES[code].answers.matchAll(/“(.+?)”/g)].map(([, words]) => words!);
    const { client } = network(sureYes);
    expect((await decide(client, agree!, TASK, "Yes, do it")).reply, `${code} yes`).toBe("approve");
    expect((await decide(client, refuse!, TASK, "Yes")).reply, `${code} no`).toBe("unclear");
  }
});

it("keeps Hindi text intact in a calendar file", () => {
  const title = "बिजली का बिल भरना और कंपनी को किस्त के लिए लिखना ".repeat(2).trim();
  const event = { uid: "1", title, notes: "पहला काम\nदूसरा काम", start: NOW, end: new Date(NOW.getTime() + 60_000), stamp: NOW };
  const file = buildIcs(event);
  expect(file.split("\r\n").every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
  expect(parseIcs(file)?.title).toBe(title);
});

describe("asking for a shorter text", () => {
  it.each([
    "Make the subject shorter",
    "make it short",
    "It should be a bit smaller",
    "I want a short subject",
    "विषय छोटा कर दो",
    "शीर्षक छोटं करा",
    "বিষয়টা ছোট করো",
    "విషయాన్ని చిన్నగా చేయండి",
    "சப்ஜெக்ட்டைச் சுருக்குங்கள்",
    "தலைப்பைச் சிறியதாக்குங்கள்",
  ])("hears it in %j", (words) => expect(asksForLess(words)).toBe(true));

  it("hears it in the translation too", () => {
    expect(asksForLess("सब्जेक्ट कम करो", "Make the subject small")).toBe(true);
  });

  it.each(["Add a short thank you", "Ask for a small discount", "Make it 6 pm", "एक छोटी सी छूट माँगो", "ஒரு சிறிய தள்ளுபடி கேளுங்கள்"])(
    "does not hear it in %j",
    (words) => expect(asksForLess(words)).toBe(false),
  );
});
