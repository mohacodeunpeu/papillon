import type { ServerStore } from "../engine/store";
import { SarvamFailure } from "./errors";

/** Pay-as-you-go list prices in rupees, read from docs.sarvam.ai pricing on 2026-12-24. */
const PRICE = {
  sttPerMinute: 0.49,
  ttsPerThousandChars: 2,
  chatInputPerMillion: 10,
  chatOutputPerMillion: 25,
  decisionInputPerMillion: 4,
  documentPerPage: 0.5,
  translationPerThousandChars: 2,
};

export const estimate = {
  stt: (seconds: number) => (seconds / 60) * PRICE.sttPerMinute,
  tts: (characters: number) => (characters / 1000) * PRICE.ttsPerThousandChars,
  translation: (characters: number) => (characters / 1000) * PRICE.translationPerThousandChars,
  decision: (inputTokens: number) => (inputTokens * PRICE.decisionInputPerMillion) / 1e6,
  document: (pages: number) => pages * PRICE.documentPerPage,
  chat: (inputTokens: number, outputTokens: number) =>
    (inputTokens * PRICE.chatInputPerMillion + outputTokens * PRICE.chatOutputPerMillion) / 1e6,
};

const limit = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return process.env[name] && Number.isFinite(value) && value >= 0 ? value : fallback;
};

/** Previews share the database, so also the daily cap, with the public site. Half of it stays for visitors. */
const dailyLimit = () => limit("SARVAM_DAILY_BUDGET_INR", 60) * (process.env.VERCEL_ENV === "preview" ? 0.5 : 1);

export type Service = "stt" | "chat" | "tts" | "decision" | "document" | "translation";

/**
 * Reserves the worst-case cost before a call so that parallel calls cannot overshoot the cap.
 * Call the result with the real cost, once it is known, to give the rest back.
 */
export async function reserve(store: ServerStore, sessionId: string, service: Service, inr: number) {
  const spend = { day: new Date().toISOString().slice(0, 10), sessionId, service };
  const accepted = await store.reserveSpend({
    ...spend,
    inr,
    dailyLimit: dailyLimit(),
    sessionLimit: limit("SARVAM_SESSION_BUDGET_INR", 10),
  });
  if (!accepted) throw new SarvamFailure("budget");
  return async (cost: number) => {
    if (!(cost < inr)) return;
    // The caps still hold without the refund, so a failure here must not cost the user their result.
    await store.releaseSpend({ ...spend, inr: inr - cost }).catch((error: unknown) => {
      console.warn("[budget] refund failed", error instanceof Error ? error.message : "unknown");
    });
  };
}

/**
 * Reserves `tries` requests that cost at most `worst` each. The result runs the work and then keeps only
 * what it cost. A request that does not say what it used counts as the worst case.
 */
export async function meter(store: ServerStore, sessionId: string, service: Service, tries: number, worst: number) {
  const settle = await reserve(store, sessionId, service, tries * worst);
  return async <T>(work: (onCost: (inr: number | null) => void) => Promise<T>): Promise<T> => {
    let cost = 0;
    try {
      return await work((inr) => {
        cost += inr ?? worst;
      });
    } finally {
      await settle(cost);
    }
  };
}
