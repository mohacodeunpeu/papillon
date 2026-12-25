import { SarvamAIClient } from "sarvamai";
import { SarvamFailure } from "./errors";

/**
 * The key, on the server only. The public site stores it as `savramapi`, because Vercel does not
 * let a secret be renamed after it is saved. `SARVAM_API_KEY` wins when both are set.
 */
const readKey = () => process.env.SARVAM_API_KEY?.trim() || process.env.savramapi?.trim();

export function isConfigured(): boolean {
  return Boolean(readKey());
}

/** `fetchImpl` lets tests exercise the real SDK without network access. */
export function createClient(fetchImpl?: typeof fetch): SarvamAIClient {
  const apiSubscriptionKey = readKey();
  if (!apiSubscriptionKey) throw new SarvamFailure("not_configured");
  return new SarvamAIClient({ apiSubscriptionKey, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
}
