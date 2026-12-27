import { deflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoProposal } from "@/lib/demo";
import { estimate, meter, reserve, restingUntil } from "@/lib/sarvam/budget";
import { createClient } from "@/lib/sarvam/client";
import { planningInput, propose, readProgress, runsAway, type PlanProgress } from "@/lib/sarvam/plan";
import { plainText, readDocument } from "@/lib/sarvam/read-document";
import { speak } from "@/lib/sarvam/speak";
import { transcribe } from "@/lib/sarvam/transcribe";
import { countPages } from "@/lib/server/pdf";
import { SqliteStore } from "@/lib/server/sqlite-store";
import { sse } from "./stream";

// These tests drive the real SDK against a fake network. They prove the request contract and the
// error handling, not that Sarvam answers. scripts/check-sarvam.ts does that with a real key.

const NOW = new Date("2026-12-26T09:00:00Z");
const ZONE = "Europe/Paris";

interface Call {
  url: string;
  headers: Headers;
  body: unknown;
}

function network(...replies: { status?: number; json?: unknown; stream?: BodyInit }[]) {
  const calls: Call[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers), body: init?.body });
    const reply = replies[Math.min(calls.length, replies.length) - 1]!;
    if (reply.stream !== undefined) {
      return new Response(reply.stream, { headers: { "Content-Type": "text/event-stream" } });
    }
    return Response.json(reply.json, { status: reply.status ?? 200 });
  }) as typeof fetch;
  return { calls, client: createClient(impl) };
}

const chat = (content: string | null) => ({
  id: "c1",
  object: "chat.completion",
  created: 1,
  model: "sarvam-105b",
  choices: [{ index: 0, finish_reason: content ? "stop" : "length", message: { role: "assistant", content } }],
});
const json = (call: Call | undefined) => JSON.parse(String(call?.body)) as Record<string, unknown>;

beforeEach(() => vi.stubEnv("SARVAM_API_KEY", "test-key-not-real"));
afterEach(() => vi.unstubAllEnvs());

describe("Saaras v4", () => {
  const audio = new File([new Uint8Array(8)], "speech.webm", { type: "audio/webm" });

  it("sends the documented request", async () => {
    const { client, calls } = network({ json: { request_id: "r", transcript: " Hello ", language_code: "en-IN" } });
    expect(await transcribe(client, audio, "en-IN")).toBe("Hello");
    expect(calls[0]!.url).toBe("https://api.sarvam.ai/speech-to-text");
    expect(calls[0]!.headers.get("api-subscription-key")).toBe("test-key-not-real");
  });

  it("reports silence", async () => {
    const { client } = network({ json: { request_id: "r", transcript: "", language_code: null } });
    await expect(transcribe(client, audio, "en-IN")).rejects.toMatchObject({ code: "no_speech" });
  });
});

describe("Sarvam 105B", () => {
  it("asks for a strict schema and returns the validated proposal", async () => {
    const proposal = demoProposal(NOW, ZONE);
    const { client, calls } = network({ json: chat(JSON.stringify(proposal)) });
    expect(await propose(client, "help", NOW, ZONE, "en-IN")).toEqual(proposal);
    expect(calls[0]!.url).toBe("https://api.sarvam.ai/v2/chat/completions");
    expect(json(calls[0])).toMatchObject({
      model: "sarvam-105b",
      reasoning_effort: "low",
      max_tokens: 4096,
      response_format: { type: "json_schema", json_schema: { strict: true } },
    });
  });

  it("retries once without reasoning, and says what was wrong", async () => {
    const proposal = demoProposal(NOW, ZONE);
    const blank = { ...proposal.tasks[0]!, title: "", urgency: 0 };
    const { client, calls } = network(
      { json: chat(JSON.stringify({ ...proposal, tasks: [blank] })) },
      { json: chat(JSON.stringify(proposal)) },
    );
    expect(await propose(client, "help", NOW, ZONE, "en-IN")).toEqual(proposal);
    expect(calls).toHaveLength(2);
    expect(json(calls[1])).toHaveProperty("reasoning_effort", null);
    const messages = json(calls[1]).messages as { role: string; content: string }[];
    expect(messages.at(-1)).toMatchObject({ role: "user", content: expect.stringContaining("tasks.0.title: Write it in words") });
  });

  it("asks again when a number was miscopied, and leaves a blank if it stays wrong", async () => {
    const plan = (account: string) => {
      const [first] = demoProposal(NOW, ZONE).tasks;
      return { summary: "A bill.", tasks: [{ ...first!, action: { ...first!.action, notes: `Account ${account}` } }] };
    };
    const right = network({ json: chat(JSON.stringify(plan("5520-112"))) }, { json: chat(JSON.stringify(plan("5520-118"))) });
    expect(await propose(right.client, "My account is 5520-118", NOW, ZONE, "en-IN")).toEqual(plan("5520-118"));
    expect(String(right.calls[1]!.body)).toContain("not in what the user gave you: 5520-112");

    const wrong = network({ json: chat(JSON.stringify(plan("5520-112"))) });
    expect(await propose(wrong.client, "My account is 5520-118", NOW, ZONE, "en-IN")).toEqual(plan("[5520-112 ?]"));
    expect(wrong.calls).toHaveLength(2);

    const cut = network({ json: chat(JSON.stringify(plan("5520-112"))) }, { status: 400, json: {} });
    expect(await propose(cut.client, "My account is 5520-118", NOW, ZONE, "en-IN")).toEqual(plan("[5520-112 ?]"));
  });

  it("asks again when the plan came back in the wrong language", async () => {
    const english = demoProposal(NOW, ZONE);
    const hindi = {
      ...english,
      tasks: [{ ...english.tasks[0]!, title: "इंटरव्यू की तैयारी का समय रखें", reason: "अभी समय रख लेने से काम हो जाएगा।" }],
    };
    const { client, calls } = network({ json: chat(JSON.stringify(english)) }, { json: chat(JSON.stringify(hindi)) });
    expect(await propose(client, "मदद", NOW, ZONE, "hi-IN")).toEqual(hindi);
    expect(String(calls[1]!.body)).toMatch(/cannot be used yet\. It is not written in Hindi\. .+ Write every text field in simple, spoken Hindi/);
  });

  describe("the subject of a letter in Hindi", () => {
    const letter = (subject: string, body = "नमस्ते,\n\nक्या मैं 5520-118 का भुगतान तीन किस्तों में कर सकता हूँ?") => {
      const [first] = demoProposal(NOW, ZONE).tasks;
      const action = { ...first!.action, tool: "draft_reply" as const, subject, body };
      return { summary: "एक बिल।", tasks: [{ ...first!, title: "भुगतान के लिए लिखें", reason: "जवाब लिखा जा चुका है।", action }] };
    };
    const subjectOf = async (written: ReturnType<typeof letter>, ...replies: { status?: number; json: unknown }[]) => {
      const { client, calls } = network({ json: chat(JSON.stringify(written)) }, ...replies);
      const plan = await propose(client, "मदद 5520-118", NOW, ZONE, "hi-IN");
      return { subject: plan.tasks[0]!.action.subject, calls };
    };

    it("is translated when the model wrote it in English", async () => {
      const { subject, calls } = await subjectOf(letter("Payment plan, 5520-118"), { json: { translated_text: "भुगतान योजना, 5520-118" } });
      expect(subject).toBe("भुगतान योजना, 5520-118");
      expect(calls[1]!.url).toContain("/translate");
      expect(json(calls[1])).toMatchObject({ source_language_code: "auto", target_language_code: "hi-IN", model: "mayura:v1" });
    });

    it.each([
      ["another number", { json: { translated_text: "भुगतान योजना, 5520-112" } }],
      ["no Hindi", { json: { translated_text: "Payment plan" } }],
      ["an error", { status: 500, json: {} }],
    ])("stays as it was when the translation has %s", async (_, reply) => {
      expect((await subjectOf(letter("Payment plan, 5520-118"), reply)).subject).toBe("Payment plan, 5520-118");
    });

    it("is left alone when it is in Hindi already, or when the letter is in English", async () => {
      for (const written of [letter("Northlight Energy: भुगतान योजना"), letter("Payment plan", "Hello,\n\nCould I pay in three parts?")]) {
        const { subject, calls } = await subjectOf(written);
        expect(subject).toBe(written.tasks[0]!.action.subject);
        expect(calls).toHaveLength(1);
      }
    });
  });

  it("reads a plan wrapped in a code fence without a second request", async () => {
    const proposal = demoProposal(NOW, ZONE);
    const { client, calls } = network({ json: chat("```json\n" + JSON.stringify(proposal) + "\n```") });
    expect(await propose(client, "help", NOW, ZONE, "en-IN")).toEqual(proposal);
    expect(calls).toHaveLength(1);
  });

  it("gives up after three unusable answers", async () => {
    const { client, calls } = network({ json: chat('{"tasks":[]}') });
    await expect(propose(client, "help", NOW, ZONE, "en-IN")).rejects.toMatchObject({ code: "bad_response" });
    expect(calls).toHaveLength(3);
  });

  it("asks again when a letter greets the person who signs it", async () => {
    const letter = (greeting: string) => {
      const [first] = demoProposal(NOW, ZONE).tasks;
      const body = `${greeting}\n\nCould I pay in three parts?\n\nThank you,\nSam Rivers`;
      return { summary: "A bill.", tasks: [{ ...first!, action: { ...first!.action, tool: "draft_reply" as const, subject: "Bill", body } }] };
    };
    const { client, calls } = network(
      { json: chat(JSON.stringify(letter("Dear Sam Rivers,"))) },
      { json: chat(JSON.stringify(letter("Dear Northlight Energy,"))) },
    );
    expect(await propose(client, "I'm Sam Rivers", NOW, ZONE, "en-IN")).toEqual(letter("Dear Northlight Energy,"));
    expect(String(calls[1]!.body)).toContain("The letter from Sam Rivers also greets Sam Rivers");
  });

  it("asks again when a letter repeats the question of the bill, but not one the user asked", async () => {
    const reply = demoProposal(NOW, ZONE).tasks.find(({ action }) => action.tool === "draft_reply")!;
    const letter = (body: string) => ({ summary: "A bill", tasks: [{ ...reply, action: { ...reply.action, body } }] });
    const [asks, says] = [letter("Can you not pay everything at once?"), letter("I cannot pay everything at once.")];
    const replies = [{ json: chat(JSON.stringify(asks)) }, { json: chat(JSON.stringify(says)) }];

    const copied = network(...replies);
    expect(await propose(copied.client, planningInput("Help me", "Can you not pay everything at once?"), NOW, ZONE, "en-IN")).toEqual(says);
    expect(String(copied.calls[1]!.body)).toContain("Give the user's own answer instead");

    const own = network(...replies);
    expect(await propose(own.client, planningInput("Can you not pay everything at once?", "A bill"), NOW, ZONE, "en-IN")).toEqual(asks);
  });

  it("asks again when a letter passes on what the company said about its payment", async () => {
    const reply = demoProposal(NOW, ZONE).tasks.find(({ action }) => action.tool === "draft_reply")!;
    const letter = (body: string) => ({ summary: "A bill", tasks: [{ ...reply, action: { ...reply.action, body } }] });
    const [wrong, right] = [letter("I have not received the payment."), letter("I have not paid yet.")];
    const { client, calls } = network({ json: chat(JSON.stringify(wrong)) }, { json: chat(JSON.stringify(right)) });
    expect(await propose(client, planningInput("Help me", "We have not received your payment."), NOW, ZONE, "en-IN")).toEqual(right);
    expect(String(calls[1]!.body)).toContain("Only the sender of the document can say that");
  });

  it("asks again when a line that is read aloud holds an email address", async () => {
    const reply = demoProposal(NOW, ZONE).tasks.find(({ action }) => action.tool === "draft_reply")!;
    const about = (reason: string) => ({ summary: "A bill", tasks: [{ ...reply, reason }] });
    const { client, calls } = network(
      { json: chat(JSON.stringify(about("The letter to help@northlight.example is ready."))) },
      { json: chat(JSON.stringify(about("The letter to Northlight is ready."))) },
    );
    expect(await propose(client, "pay help@northlight.example", NOW, ZONE, "en-IN")).toEqual(about("The letter to Northlight is ready."));
    expect(String(calls[1]!.body)).toContain("Use the name instead");
  });

  it("logs which field was refused, and never what the user or the model wrote", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const plan = demoProposal(NOW, ZONE);
    const { client } = network({ json: chat(JSON.stringify({ ...plan, summary: "private ".repeat(60) })) });
    await expect(propose(client, "my secret", NOW, ZONE, "en-IN")).rejects.toMatchObject({ code: "bad_response" });
    expect(log).toHaveBeenCalledTimes(3);
    const logged = log.mock.calls.flat().join("\n");
    expect(logged).toContain("summary: Too big");
    expect(logged).not.toMatch(/private|secret/);
    log.mockRestore();
  });
});

describe("Sarvam 105B, read while it writes", () => {
  const proposal = demoProposal(NOW, ZONE);

  it("reports the summary and each task title as they arrive", async () => {
    const { client, calls } = network({ stream: sse(JSON.stringify(proposal)) });
    const seen: PlanProgress[] = [];
    expect(await propose(client, "help", NOW, ZONE, "en-IN", (progress) => seen.push(progress))).toEqual(proposal);
    expect(json(calls[0])).toMatchObject({ stream: true, model: "sarvam-105b" });
    expect(seen).toContainEqual({ summary: proposal.summary, titles: [] });
    expect(seen.at(-1)).toEqual({ summary: proposal.summary, titles: proposal.tasks.map((task) => task.title) });
  });

  it("reads the real cost from the last chunk, which has no choices", async () => {
    const usage = { prompt_tokens: 3000, completion_tokens: 600, total_tokens: 3600 };
    const last = `data: ${JSON.stringify({ choices: [], usage })}\n\ndata: [DONE]\n\n`;
    const { client, calls } = network({ stream: sse(JSON.stringify(proposal)).replace("data: [DONE]\n\n", last) });
    const costs: (number | null)[] = [];
    await propose(client, "help", NOW, ZONE, "en-IN", () => undefined, (inr) => costs.push(inr));
    expect(json(calls[0])).toMatchObject({ stream_options: { include_usage: true } });
    expect(costs).toEqual([estimate.chat(3000, 600)]);
  });

  it("stops reading when the model writes nothing but blanks", async () => {
    const proposal = demoProposal(NOW, ZONE);
    let read = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        read += 1;
        const content = read === 1 ? "{" : " ".repeat(20);
        controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`));
        if (read > 500) controller.close();
      },
    });
    const { client, calls } = network({ stream: endless }, { stream: sse(JSON.stringify(proposal)) });
    expect(await propose(client, "help", NOW, ZONE, "en-IN", () => undefined)).toEqual(proposal);
    expect(calls).toHaveLength(2);
    expect(read).toBeLessThan(20);
  });

  it.each([
    ["one digit", "0".repeat(90), true],
    ["a phrase", "and then the bill ".repeat(5), true],
    ["blanks of two kinds", "\n ".repeat(45), true],
    ["a line under a title", `Agenda\n${"-".repeat(40)}`, false],
    ["a normal letter", "Dear Northlight Energy, I cannot pay 84.20 at once. Could I pay it in three parts, starting in January?", false],
  ])("knows when a model repeats itself: %s", (_, text, expected) => {
    expect(runsAway(text)).toBe(expected);
  });

  it("falls back to a plain request when the stream is cut", async () => {
    const { client, calls } = network(
      { stream: sse(JSON.stringify(proposal).slice(0, 300)) },
      { json: chat(JSON.stringify(proposal)) },
    );
    expect(await propose(client, "help", NOW, ZONE, "en-IN", () => undefined)).toEqual(proposal);
    expect(json(calls[1])).toMatchObject({ stream: false, reasoning_effort: null });
  });

  it("falls back to a plain request when streaming is refused or the connection drops", async () => {
    const dropped = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(sse('{"summary":"Half').replace("data: [DONE]\n\n", "")));
        controller.error(new TypeError("terminated"));
      },
    });
    for (const broken of [{ status: 400, json: { error: { message: "x", code: "y" } } }, { stream: dropped }]) {
      const { client, calls } = network(broken, { json: chat(JSON.stringify(proposal)) });
      expect(await propose(client, "help", NOW, ZONE, "en-IN", () => undefined)).toEqual(proposal);
      expect(calls).toHaveLength(2);
    }
  });

  it("does not spend a second request on a refused key", async () => {
    const { client, calls } = network({ status: 403, json: { error: { message: "x", code: "y" } } });
    await expect(propose(client, "help", NOW, ZONE, "en-IN", () => undefined)).rejects.toMatchObject({ code: "auth" });
    expect(calls).toHaveLength(1);
  });

  it("maps an error before the first token", async () => {
    const { client } = network({ status: 402, json: { error: { message: "x", code: "y", request_id: "r" } } });
    await expect(propose(client, "help", NOW, ZONE, "en-IN", () => undefined)).rejects.toMatchObject({ code: "credits" });
  });

  it("does not mistake an action title or an unfinished string for a task", () => {
    expect(readProgress('{"summary":"A \\"big\\" week","tasks":[{"title":"One","action":{"title":"No"}},{"title":"Tw')).toEqual({
      summary: 'A "big" week',
      titles: ["One"],
    });
  });

  it("marks the text of a photo as a document", () => {
    expect(planningInput("Deal with this", "Due 3 January")).toContain("<document>\nDue 3 January\n</document>");
  });
});

describe("Document AI", () => {
  const photo = new File([new Uint8Array(8)], "document.jpg", { type: "image/jpeg" });
  const status = (value: string) => ({
    json: { job_id: "j1", status: value, usage: {}, created_at: "", updated_at: "", documents: [] },
  });
  const accepted = { json: { job_id: "j1", status: "pending", run_id: "r1" } };
  const result = (blocks: unknown[]) => ({
    json: { type: "digitise", job_id: "j1", status: "completed", usage: {}, documents: [{ pages: [{ page_num: 1, blocks }] }] },
  });
  const quick = { pollMs: 1, deadlineMs: 500 };

  it("submits, waits, and returns the text in reading order", async () => {
    const { client, calls } = network(
      accepted,
      status("running"),
      status("completed"),
      result([
        { text: "<table><tr><td>Total</td><td>84.20</td></tr></table>", reading_order: 2 },
        { text: "Northlight Energy", reading_order: 1 },
      ]),
    );
    expect(await readDocument(client, photo, "en-IN", quick)).toBe("Northlight Energy\nTotal | 84.20");
    expect(calls).toHaveLength(4);
    expect(calls[0]!.headers.get("api-subscription-key")).toBe("test-key-not-real");
    expect(calls[1]!.url).toContain("j1");
  });

  it.each([
    ["a rejected job", [accepted, status("rejected")], "unreadable"],
    ["an empty page", [accepted, status("completed"), result([])], "unreadable"],
    ["a job that never ends", [accepted, status("running")], "timeout"],
  ])("reports %s", async (_, replies, code) => {
    const { client } = network(...replies);
    await expect(readDocument(client, photo, "en-IN", { pollMs: 1, deadlineMs: 20 })).rejects.toMatchObject({ code });
  });

  it("turns markup into words", () => {
    expect(plainText("<p>Tom &amp; Co</p><p>Pay&nbsp;now</p>")).toBe("Tom & Co\nPay now");
  });

  it("counts PDF pages, also in compressed files, and refuses to guess", () => {
    expect(countPages(Buffer.from("%PDF-1.4 /Type /Pages /Type /Page /Type/Page"))).toBe(2);
    const packed = deflateSync(Buffer.from("<</Type/Page>> <</Type /Page /Parent 1 0 R>> <</Type/Page>>"));
    const file = Buffer.concat([
      Buffer.from("%PDF-1.7 1 0 obj <</Type/ObjStm/Filter/FlateDecode>> stream\r\n"),
      packed,
      Buffer.from("\r\nendstream"),
    ]);
    expect(countPages(file)).toBe(3);
    expect(countPages(Buffer.from("%PDF-1.7"))).toBe(Infinity);
  });
});

describe("Bulbul v4 Flash", () => {
  it("sets the model explicitly and decodes the audio", async () => {
    const { client, calls } = network({ json: { request_id: "r", audios: [Buffer.from("mp3").toString("base64")] } });
    expect((await speak(client, "Done.", "en-IN")).toString()).toBe("mp3");
    expect(calls[0]!.url).toBe("https://api.sarvam.ai/text-to-speech");
    expect(json(calls[0])).toMatchObject({ model: "bulbul:v4-flash", language_code: "en-IN" });
  });
});

describe("API errors", () => {
  it.each([
    [400, "bad_request"],
    [402, "credits"],
    [403, "auth"],
    [429, "rate_limited"],
    [500, "unavailable"],
    [503, "unavailable"],
  ])("maps %i to %s without leaking details", async (status, code) => {
    const { client } = network({
      status,
      json: { error: { message: "internal detail", code: "x", request_id: "r" } },
    });
    const failure = await speak(client, "Hi", "en-IN").catch((error: unknown) => error);
    expect(failure).toMatchObject({ code });
    expect((failure as Error).message).not.toContain("internal detail");
  });

  it("keeps Sarvam's reason for the server log and out of the message", async () => {
    const { client } = network({ status: 400, json: { error: { code: "invalid_request", message: "Unknown speaker" } } });
    const failure = await speak(client, "Hi", "en-IN").catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: "bad_request", internal: expect.stringContaining("invalid_request: Unknown speaker") });
    expect((failure as Error).message).not.toContain("speaker");
  });

  it("maps a dropped connection", async () => {
    const client = createClient((async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch);
    await expect(speak(client, "Hi", "en-IN")).rejects.toMatchObject({ code: "unavailable" });
  });

  it("refuses to start without a key", () => {
    vi.stubEnv("SARVAM_API_KEY", "");
    expect(() => createClient()).toThrow(expect.objectContaining({ code: "not_configured" }));
  });
});

describe("budget", () => {
  it("stops at the session cap and at the daily cap", async () => {
    vi.stubEnv("SARVAM_SESSION_BUDGET_INR", "2");
    vi.stubEnv("SARVAM_DAILY_BUDGET_INR", "3");
    const store = new SqliteStore(":memory:");
    await reserve(store, "a", "tts", 1.5);
    await expect(reserve(store, "a", "tts", 1)).rejects.toMatchObject({ code: "budget" });
    await reserve(store, "b", "tts", 1.5);
    await expect(reserve(store, "c", "tts", 0.5)).rejects.toMatchObject({ code: "budget" });
  });

  it("says when real calls come back, before a visit that would not fit", async () => {
    vi.stubEnv("SARVAM_SESSION_BUDGET_INR", "6");
    vi.stubEnv("SARVAM_DAILY_BUDGET_INR", "10");
    const store = new SqliteStore(":memory:");
    const tomorrow = new Date(new Date().setUTCHours(24, 0, 0, 0)).toISOString();
    expect(await restingUntil(store, "a")).toBeNull();
    await reserve(store, "a", "tts", 4);
    expect(await restingUntil(store, "a")).toBe(tomorrow);
    expect(await restingUntil(store, "b")).toBeNull();
    await reserve(store, "b", "tts", 4);
    expect(await restingUntil(store, "c")).toBe(tomorrow);
    expect(await restingUntil(store, "c", new Date(tomorrow))).toBeNull();
  });

  it("keeps half of the daily cap for the public site", async () => {
    vi.stubEnv("SARVAM_DAILY_BUDGET_INR", "4");
    const store = new SqliteStore(":memory:");
    vi.stubEnv("VERCEL_ENV", "preview");
    await reserve(store, "test", "tts", 2);
    await expect(reserve(store, "test", "tts", 0.1)).rejects.toMatchObject({ code: "budget" });
    vi.stubEnv("VERCEL_ENV", "production");
    await reserve(store, "visitor", "tts", 2);
    await expect(reserve(store, "visitor", "tts", 0.1)).rejects.toMatchObject({ code: "budget" });
  });

  describe("real cost of a plan", () => {
    const proposal = demoProposal(NOW, ZONE);
    const usage = { prompt_tokens: 3000, completion_tokens: 600, total_tokens: 3600 };
    const answer = { ...chat(JSON.stringify(proposal)), usage };
    /** Reserves two tries of 2 rupees each, then returns what the plan kept of them. */
    const costOf = async (...replies: Parameters<typeof network>) => {
      vi.stubEnv("SARVAM_SESSION_BUDGET_INR", "10");
      const released = vi.fn(async () => undefined);
      const store = Object.assign(new SqliteStore(":memory:"), { releaseSpend: released });
      const spend = await meter(store, "a", "chat", 2, 2);
      const { client, calls } = network(...replies);
      await spend((onCost) => propose(client, "help", NOW, ZONE, "en-IN", undefined, onCost)).catch(() => undefined);
      const back = released.mock.calls.map(([given]: unknown[]) => (given as { inr: number }).inr);
      return { cost: 4 - (back[0] ?? 0), calls };
    };

    it("keeps only what the answer says it used", async () => {
      expect((await costOf({ json: answer })).cost).toBeCloseTo(estimate.chat(3000, 600));
    });

    it("counts both tries", async () => {
      const { cost, calls } = await costOf({ json: { ...chat("{}"), usage } }, { json: answer });
      expect(calls).toHaveLength(2);
      expect(cost).toBeCloseTo(2 * estimate.chat(3000, 600));
    });

    it("counts the worst case when a request failed or did not say", async () => {
      expect((await costOf({ json: chat(JSON.stringify(proposal)) })).cost).toBeCloseTo(2);
      expect((await costOf({ status: 401, json: {} })).cost).toBe(2);
    });
  });
});
