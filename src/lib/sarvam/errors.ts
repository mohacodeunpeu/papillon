import { SarvamAIError, SarvamAITimeoutError } from "sarvamai";

export type FailureCode =
  | "not_configured"
  | "auth"
  | "credits"
  | "budget"
  | "rate_limited"
  | "timeout"
  | "unavailable"
  | "bad_request"
  | "bad_response"
  | "bad_revision"
  | "no_speech"
  | "unreadable";

const MESSAGES: Record<FailureCode, string> = {
  not_configured: "Live mode is not set up on this server yet. The guided demo works without it.",
  auth: "The server's Sarvam key was refused. The guided demo still works.",
  credits: "The Sarvam credit balance is empty. The guided demo still works.",
  budget: "Today's Sarvam budget for this app is used up. The guided demo still works.",
  rate_limited: "Sarvam is receiving too many requests. Wait a few seconds and try again.",
  timeout: "Sarvam took too long to answer. Nothing was executed. Try again.",
  unavailable: "Sarvam could not be reached. Nothing was executed. Try again.",
  bad_request: "Sarvam could not process that input. Try a shorter or clearer one.",
  bad_response: "The plan that came back was not usable, so nothing was executed. Try rephrasing.",
  bad_revision: "That change could not be applied. Edit the fields below instead.",
  no_speech: "No speech was detected. Move closer to the microphone and try again.",
  unreadable: "No text could be read in that picture. Try a sharper photo, or say it instead.",
};

const HTTP_STATUS: Record<FailureCode, number> = {
  not_configured: 503,
  auth: 503,
  credits: 503,
  budget: 429,
  rate_limited: 429,
  timeout: 504,
  unavailable: 502,
  bad_request: 422,
  bad_response: 502,
  bad_revision: 422,
  no_speech: 422,
  unreadable: 422,
};

export class SarvamFailure extends Error {
  readonly httpStatus: number;

  constructor(
    readonly code: FailureCode,
    /** For server logs only. Never sent to the browser. */
    readonly internal = "",
  ) {
    super(MESSAGES[code]);
    this.name = "SarvamFailure";
    this.httpStatus = HTTP_STATUS[code];
  }
}

/** Sarvam's own reason, such as an unknown voice. Without it a refused request cannot be explained. */
function reasonOf(body: unknown): string {
  const error = (body as { error?: { code?: unknown; message?: unknown } } | null | undefined)?.error;
  return [error?.code, error?.message]
    .filter((part) => typeof part === "string")
    .join(": ")
    .replace(/\s+/g, " ")
    .slice(0, 200);
}

export function toFailure(error: unknown): SarvamFailure {
  if (error instanceof SarvamFailure) return error;
  if (error instanceof SarvamAITimeoutError) return new SarvamFailure("timeout");
  if (error instanceof SarvamAIError) {
    const internal = `status=${error.statusCode ?? "none"} request_id=${error.requestId ?? "none"} ${reasonOf(error.body)}`.trim();
    switch (error.statusCode) {
      case 401:
      case 403:
        return new SarvamFailure("auth", internal);
      case 402:
        return new SarvamFailure("credits", internal);
      case 429:
        return new SarvamFailure("rate_limited", internal);
      case 400:
      case 413:
      case 422:
        return new SarvamFailure("bad_request", internal);
      case 408:
      case 504:
        return new SarvamFailure("timeout", internal);
      default:
        return new SarvamFailure("unavailable", internal);
    }
  }
  if (error instanceof Error && error.name === "TimeoutError") return new SarvamFailure("timeout");
  return new SarvamFailure("unavailable", error instanceof Error ? error.name : "unknown");
}
