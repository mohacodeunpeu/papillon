import { beforeEach, describe, expect, it, vi } from "vitest";
import { demoProposal } from "@/lib/demo";
import type { Action, Run } from "@/lib/domain";
import { createClient } from "@/lib/sarvam/client";
import { decide, type Reply } from "@/lib/sarvam/decide";
import { revise } from "@/lib/sarvam/plan";
import { answer, startRun } from "@/lib/engine/engine";
import { SqliteStore } from "@/lib/server/sqlite-store";
import { streamed } from "./stream";

const NOW = new Date("2026-12-26T09:00:00Z");
const ZONE = "Europe/Paris";
const ACTION: Action = {
  tool: "create_event",
  title: "Prep",
  startLocal: "2026-12-27T10:00",
  durationMinutes: 45,
  notes: "",
};

/** `reply` is JSON, or a string that arrives as a stream. */
function network(reply: unknown) {
  const bodies: Record<string, unknown>[] = [];
  const urls: string[] = [];
  const client = createClient((async (input: string | URL | Request, init?: RequestInit) => {
    urls.push(String(input));
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return typeof reply === "string" ? streamed(reply) : Response.json(reply);
  }) as typeof fetch);
  return { client, bodies, urls };
}

const prism = (choice: Reply, probability: number) => ({
  model: "sarvam-prism",
  answers: { reply: { type: "choice", choice, confidence: probability, probabilities: { [choice]: probability } } },
  usage: { input_tokens: 90, output_tokens: 0 },
});

beforeEach(() => vi.stubEnv("SARVAM_API_KEY", "test-key-not-real"));

describe("Sarvam Prism decision", () => {
  it("accepts a confident yes", async () => {
    const { client, bodies, urls } = network(prism("approve", 0.97));
    expect(await decide(client, "Yes, do it", ACTION)).toEqual({ reply: "approve", probability: 0.97 });
    expect(urls[0]).toBe("https://api.sarvam.ai/v2/systemone");
    expect(bodies[0]).toMatchObject({ model: "sarvam-prism", state: { user_reply: "Yes, do it" } });
  });

  it("treats a yes below the threshold as unclear", async () => {
    const { client } = network(prism("approve", 0.89));
    expect((await decide(client, "Yeah I guess", ACTION)).reply).toBe("unclear");
  });

  it.each(["Yes but at 6 pm", "Don't do it", "Yes, wait", "OK, if it is free"])(
    "never lets the model turn %j into a yes",
    async (words) => {
      const { client } = network(prism("approve", 0.99));
      expect((await decide(client, words, ACTION)).reply).toBe("unclear");
    },
  );

  it("needs less certainty for a change, which executes nothing, than for a yes or a no", async () => {
    const replyAt = async (choice: Reply, probability: number) =>
      (await decide(network(prism(choice, probability)).client, "Six in the evening", ACTION)).reply;
    expect(await replyAt("change", 0.7)).toBe("change");
    expect(await replyAt("change", 0.55)).toBe("unclear");
    expect(await replyAt("approve", 0.7)).toBe("unclear");
    expect(await replyAt("skip", 0.7)).toBe("unclear");
  });

  it("rejects an answer outside the schema", async () => {
    const { client } = network({ model: "sarvam-prism", answers: {} });
    await expect(decide(client, "yes", ACTION)).rejects.toMatchObject({ code: "bad_response" });
  });
});

describe("spoken change", () => {
  const changes = (...changed: [field: string, value: string][]) =>
    JSON.stringify({ changes: changed.map(([field, value]) => ({ field, value })) });

  it("returns the edited action", async () => {
    const { client, bodies } = network(changes(["start_local", "2026-12-27T18:00"]));
    expect(await revise(client, ACTION, "make it 6 pm", NOW, ZONE)).toEqual({
      ...ACTION,
      startLocal: "2026-12-27T18:00",
    });
    expect(bodies[0]).toHaveProperty("reasoning_effort", null);
  });

  it("asks only for the fields of this tool", async () => {
    const { client, bodies } = network(changes(["duration_minutes", "30"]));
    expect(await revise(client, ACTION, "half an hour", NOW, ZONE)).toEqual({ ...ACTION, durationMinutes: 30 });
    const format = bodies[0]!.response_format as { json_schema: { schema: unknown } };
    expect(JSON.stringify(format.json_schema.schema)).toContain('["title","start_local","duration_minutes","notes"]');
  });

  it("asks once more when the text came back unchanged", async () => {
    const reasoning: unknown[] = [];
    let lastMessage = "";
    const client = createClient((async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as { reasoning_effort: unknown; messages: { content: string }[] };
      reasoning.push(body.reasoning_effort);
      lastMessage = body.messages.at(-1)!.content;
      return streamed(
        reasoning.length === 1
          ? changes(["title", ACTION.title])
          : JSON.stringify({ field: "title", versions: [ACTION.title, "Preparation", "Get ready"] }),
      );
    }) as typeof fetch);
    expect(await revise(client, ACTION, "a clearer title", NOW, ZONE)).toEqual({ ...ACTION, title: "Preparation" });
    // Quick first, then with some thought.
    expect(reasoning).toEqual([null, "low"]);
    expect(lastMessage).toContain("nothing changed");
  });

  it("does not take a longer text for a shorter one", async () => {
    const letter: Action = { tool: "draft_reply", to: "", subject: "Payment plan request", body: "Hello" };
    const bodies: string[] = [];
    const client = createClient((async (_url: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return streamed(
        bodies.length === 1
          ? changes(["subject", "A request for a payment plan"])
          : JSON.stringify({ field: "subject", versions: ["Payment plan requests", "Payment plan", "Plan"] }),
      );
    }) as typeof fetch);
    expect(await revise(client, letter, "Make the subject shorter", NOW, ZONE)).toEqual({ ...letter, subject: "Payment plan" });
    // The second request names the line, its size and a limit, and can only answer with that field.
    expect(bodies[1]).toContain('subject is now \\"Payment plan request\\". That is 3 words.');
    expect(bodies[1]).toContain("each with at most 2 words");
    expect(bodies[1]).toContain('"enum":["subject"]');
  });

  it("does not count one shorter line when another one grew", async () => {
    const letter: Action = { tool: "draft_reply", to: "", subject: "Payment plan request", body: "Hello" };
    const { client } = network(changes(["subject", "Payment plan"], ["body", "Hello and good morning"]));
    await expect(revise(client, letter, "make it shorter", NOW, ZONE)).rejects.toMatchObject({ code: "bad_revision" });
  });

  it("wants a clearly shorter text, and takes a slightly shorter one only when there is no other", async () => {
    const letter: Action = { tool: "draft_reply", to: "", subject: "Payment plan request for account 5520-118", body: "Hello" };
    const slight = "Payment plan request, account 5520-118";
    const revised = async (...versions: string[]) => {
      let request = 0;
      const client = createClient((async () =>
        streamed((request += 1) === 1 ? changes(["subject", slight]) : JSON.stringify({ field: "subject", versions }))) as typeof fetch);
      return (await revise(client, letter, "Make the subject shorter", NOW, ZONE)) as { subject: string };
    };
    expect((await revised("...", "Payment plan, 5520-118")).subject).toBe("Payment plan, 5520-118");
    expect((await revised("...", "—")).subject).toBe(slight);
  });

  it("asks again when a number was copied wrong", async () => {
    const letter: Action = { tool: "draft_reply", to: "", subject: "Payment plan for account 5520-118", body: "Hello" };
    const bodies: string[] = [];
    const client = createClient((async (_url: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return streamed(
        bodies.length === 1
          ? changes(["subject", "Account 5520-112"])
          : JSON.stringify({ field: "subject", versions: ["Plan, account 5520-112", "Account 5520-118", "Payment plan"] }),
      );
    }) as typeof fetch);
    expect(await revise(client, letter, "Make the subject shorter", NOW, ZONE)).toEqual({ ...letter, subject: "Account 5520-118" });
    expect(bodies[1]).toContain("5520-112 is not in the action");
  });

  // The three edits that went wrong in the real runs of 27 December, with what the model answered then.
  it.each([
    ["Hindi, as long as before", "विषय छोटा कर दो", "Make the subject small", "भुगतान योजना के लिए अनुरोध - खाता 5520-118", "भुगतान योजना के लिए अनुरोध (खाता 5520-118)", "भुगतान योजना, 5520-118", "it is not shorter"],
    ["Tamil, now in English", "சப்ஜெக்ட்டைச் சுருக்குங்கள்", "Condense the subject", "இரண்டாவது நினைவூட்டல் - Account 5520-118", "2nd reminder - Account 5520-118", "நினைவூட்டல் 5520-118", "it is in another language"],
    ["Telugu, without the account number", "విషయాన్ని చిన్నగా చేయండి", "Make the topic small", "చెల్లింపు ప్రణాళిక అభ్యర్థన - ఖాతా 5520-118", "రిఫరెన్స్ NL-84213 కోసం చెల్లింపు ప్రణాళిక", "చెల్లింపు ప్రణాళిక, 5520-118", "5520-118 is no longer in the action"],
  ])("asks again for a shorter subject in %s", async (_, words, english, subject, bad, good, problem) => {
    const letter: Action = { tool: "draft_reply", to: "", subject, body: "NL-84213" };
    const bodies: string[] = [];
    const client = createClient((async (_url: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return streamed(bodies.length === 1 ? changes(["subject", bad]) : JSON.stringify({ field: "subject", versions: [bad, good, good] }));
    }) as typeof fetch);
    expect(await revise(client, letter, words, NOW, ZONE, english)).toEqual({ ...letter, subject: good });
    expect(bodies[1]).toContain(problem);
  });

  it("puts the account number back when a good short subject left it out", async () => {
    const letter: Action = { tool: "draft_reply", to: "", subject: "చెల్లింపు ప్రణాళిక అభ్యర్థన - Account 5520-118", body: "నమస్కారం" };
    const { client, bodies } = network(changes(["subject", "చెల్లింపు ప్రణాళిక"]));
    const revised = await revise(client, letter, "విషయాన్ని చిన్నగా చేయండి", NOW, ZONE, "Make the topic small");
    expect(revised).toEqual({ ...letter, subject: "చెల్లింపు ప్రణాళిక, 5520-118" });
    expect(bodies).toHaveLength(1);
  });

  it("lets a number go when the user asks for that", async () => {
    const letter: Action = { tool: "draft_reply", to: "", subject: "Payment plan for account 5520-118", body: "Hello" };
    const { client } = network(changes(["subject", "Payment plan"]));
    expect(await revise(client, letter, "Make it shorter, without the account number", NOW, ZONE)).toEqual({ ...letter, subject: "Payment plan" });
  });

  it("falls back to a plain request when the stream breaks", async () => {
    const streams: unknown[] = [];
    const client = createClient((async (_url: string, init: RequestInit) => {
      const { stream } = JSON.parse(String(init.body)) as { stream: boolean };
      streams.push(stream);
      if (stream) return streamed('{"changes": [{"fi');
      const message = { role: "assistant", content: changes(["title", "Preparation"]) };
      return Response.json({ id: "c", object: "chat.completion", created: 1, model: "sarvam-105b", choices: [{ index: 0, finish_reason: "stop", message }] });
    }) as typeof fetch);
    expect(await revise(client, ACTION, "a clearer title", NOW, ZONE)).toEqual({ ...ACTION, title: "Preparation" });
    expect(streams).toEqual([true, false]);
  });

  it("passes on what the user said in English when it was said in another language", async () => {
    const { client, bodies } = network(changes(["title", "तैयारी"]));
    await revise(client, { ...ACTION, title: "इंटरव्यू की तैयारी" }, "शीर्षक छोटा करो", NOW, ZONE, "Make the title shorter");
    expect(JSON.stringify(bodies[0])).toContain("Make the title shorter");
  });

  it("turns a number nobody said into a blank when the second try is no better", async () => {
    const letter: Action = { tool: "draft_reply", to: "", subject: "Account 5520-118", body: "Hello" };
    const { client } = network(changes(["subject", "About 5520-112"]));
    expect(await revise(client, letter, "name my account in the subject", NOW, ZONE)).toEqual({ ...letter, subject: "About [5520-112 ?]" });
  });

  it.each([
    ["another tool", ["tool", "create_task"]],
    ["a field this tool does not have", ["body", "Hello"]],
    ["a past date", ["start_local", "2020-01-01T10:00"]],
    ["a length that is not a number", ["duration_minutes", "soon"]],
    ["a change that changes nothing", ["title", ACTION.title]],
  ] as [string, [string, string]][])("refuses %s", async (_, change) => {
    const { client } = network(changes(change));
    await expect(revise(client, ACTION, "x", NOW, ZONE)).rejects.toMatchObject({ code: "bad_revision" });
  });
});

describe("acting on the answer", () => {
  let store: SqliteStore;
  let run: Run;
  const later = { ...ACTION, startLocal: "2026-12-27T18:00" };
  const say = (reply: Reply, action: unknown = run.tasks[0]!.action) =>
    answer({
      store,
      sessionId: "a",
      runId: run.id,
      taskId: run.currentTaskId!,
      action,
      words: "words",
      decide: async () => ({ reply, probability: 0.95 }),
      revise: async () => later,
      now: () => NOW,
    });

  beforeEach(async () => {
    store = new SqliteStore(":memory:");
    run = await startRun({
      store,
      sessionId: "a",
      mode: "live",
      reading: "test",
      intention: "help",
      timeZone: ZONE,
      propose: async (now) => demoProposal(now, ZONE),
      now: () => NOW,
    });
  });

  it("executes a yes and keeps the words in the receipt", async () => {
    const result = await say("approve");
    expect(result).toMatchObject({
      kind: "approved",
      run: { state: "REPORT", receipts: [{ approval: { method: "voice", words: "words", probability: 0.95 } }] },
    });
  });

  it.each(["change", "unclear"] as const)("executes nothing on %s", async (reply) => {
    const result = await say(reply);
    expect(result.kind).toBe(reply === "change" ? "changed" : "unclear");
    expect((await store.getRun("a", run.id))!.run).toEqual(run);
  });

  it("skips on a no", async () => {
    expect(await say("skip")).toMatchObject({ kind: "skipped", run: { state: "APPROVAL", receipts: [] } });
  });

  it("applies the permission check to a spoken yes as well", async () => {
    const past = { ...run.tasks[0]!.action, startLocal: "2020-01-01T10:00" };
    await expect(say("approve", past)).rejects.toMatchObject({ httpStatus: 422 });
    await expect(say("approve", { tool: "create_task", title: "x", notes: "" })).rejects.toMatchObject({
      httpStatus: 422,
    });
  });
});
