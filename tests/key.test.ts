import { beforeEach, expect, it, vi } from "vitest";
import { createClient, isConfigured } from "@/lib/sarvam/client";
import { transcribe } from "@/lib/sarvam/transcribe";

/** The key that reaches Sarvam with the settings of the test. */
async function sentKey(): Promise<string | null> {
  let key: string | null = null;
  const client = createClient((async (_input: unknown, init?: RequestInit) => {
    key = new Headers(init?.headers).get("api-subscription-key");
    return Response.json({ request_id: "r", transcript: "yes" });
  }) as typeof fetch);
  await transcribe(client, new File(["x"], "speech.webm"), "en-IN");
  return key;
}

beforeEach(() => {
  vi.stubEnv("SARVAM_API_KEY", "");
  vi.stubEnv("savramapi", "");
});

it("is not live without a key under either name", () => {
  expect(isConfigured()).toBe(false);
  expect(() => createClient()).toThrow();
});

it("accepts the name the key has on the public site, without stray spaces", async () => {
  vi.stubEnv("savramapi", " second-not-real\n");
  expect(isConfigured()).toBe(true);
  expect(await sentKey()).toBe("second-not-real");
});

it("prefers the documented name", async () => {
  vi.stubEnv("SARVAM_API_KEY", "first-not-real");
  vi.stubEnv("savramapi", "second-not-real");
  expect(await sentKey()).toBe("first-not-real");
});
