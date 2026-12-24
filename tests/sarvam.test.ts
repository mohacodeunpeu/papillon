import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoProposal } from "@/lib/demo";
import { reserve } from "@/lib/sarvam/budget";
import { createClient } from "@/lib/sarvam/client";
import { propose } from "@/lib/sarvam/plan";
import { speak } from "@/lib/sarvam/speak";
import { transcribe } from "@/lib/sarvam/transcribe";
import { SqliteStore } from "@/lib/server/sqlite-store";

// These tests drive the real SDK against a fake network. They prove the request contract and the
// error handling, not that Sarvam answers. scripts/check-sarvam.ts does that with a real key.

const NOW = new Date("2026-12-26T09:00:00Z");
const ZONE = "Europe/Paris";

interface Call {
  url: string;
  headers: Headers;
  body: unknown;
}

function network(...replies: { status?: number; json: unknown }[]) {
  const calls: Call[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers), body: init?.body });
    const reply = replies[Math.min(calls.length, replies.length) - 1]!;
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
    expect(await transcribe(client, audio)).toBe("Hello");
    expect(calls[0]!.url).toBe("https://api.sarvam.ai/speech-to-text");
    expect(calls[0]!.headers.get("api-subscription-key")).toBe("test-key-not-real");
  });

  it("reports silence", async () => {
    const { client } = network({ json: { request_id: "r", transcript: "", language_code: null } });
    await expect(transcribe(client, audio)).rejects.toMatchObject({ code: "no_speech" });
  });
});

describe("Sarvam 105B", () => {
  it("asks for a strict schema and returns the validated proposal", async () => {
    const proposal = demoProposal(NOW, ZONE);
    const { client, calls } = network({ json: chat(JSON.stringify(proposal)) });
    expect(await propose(client, "help", NOW, ZONE)).toEqual(proposal);
    expect(calls[0]!.url).toBe("https://api.sarvam.ai/v2/chat/completions");
    expect(json(calls[0])).toMatchObject({
      model: "sarvam-105b",
      reasoning_effort: "low",
      max_tokens: 4096,
      response_format: { type: "json_schema", json_schema: { strict: true } },
    });
  });

  it("retries once without reasoning when no JSON came back", async () => {
    const { client, calls } = network(
      { json: chat(null) },
      { json: chat(JSON.stringify(demoProposal(NOW, ZONE))) },
    );
    await propose(client, "help", NOW, ZONE);
    expect(calls).toHaveLength(2);
    expect(json(calls[1])).toHaveProperty("reasoning_effort", null);
  });

  it("gives up after two unusable answers", async () => {
    const { client, calls } = network({ json: chat('{"tasks":[]}') });
    await expect(propose(client, "help", NOW, ZONE)).rejects.toMatchObject({ code: "bad_response" });
    expect(calls).toHaveLength(2);
  });
});

describe("Bulbul v4 Flash", () => {
  it("sets the model explicitly and decodes the audio", async () => {
    const { client, calls } = network({ json: { request_id: "r", audios: [Buffer.from("mp3").toString("base64")] } });
    expect((await speak(client, "Done.")).toString()).toBe("mp3");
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
    const failure = await speak(client, "Hi").catch((error: unknown) => error);
    expect(failure).toMatchObject({ code });
    expect((failure as Error).message).not.toContain("internal detail");
  });

  it("maps a dropped connection", async () => {
    const client = createClient((async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch);
    await expect(speak(client, "Hi")).rejects.toMatchObject({ code: "unavailable" });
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
});
