import { SarvamAIClient } from "sarvamai";
import { SarvamFailure } from "./errors";

export function isConfigured(): boolean {
  return Boolean(process.env.SARVAM_API_KEY?.trim());
}

/** `fetchImpl` lets tests exercise the real SDK without network access. */
export function createClient(fetchImpl?: typeof fetch): SarvamAIClient {
  const apiSubscriptionKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiSubscriptionKey) throw new SarvamFailure("not_configured");
  return new SarvamAIClient({ apiSubscriptionKey, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
}
