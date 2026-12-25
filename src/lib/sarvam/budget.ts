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

export type Service = "stt" | "chat" | "tts" | "decision" | "document" | "translation";

/** Reserves the worst-case cost before a call so that parallel calls cannot overshoot the cap. */
export async function reserve(store: ServerStore, sessionId: string, service: Service, inr: number) {
  const accepted = await store.reserveSpend({
    sessionId,
    service,
    inr,
    dailyLimit: limit("SARVAM_DAILY_BUDGET_INR", 60),
    sessionLimit: limit("SARVAM_SESSION_BUDGET_INR", 10),
  });
  if (!accepted) throw new SarvamFailure("budget");
}
