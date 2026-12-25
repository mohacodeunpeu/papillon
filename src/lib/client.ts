import type { PlanLine } from "@/app/api/runs/route";
import type { Action, FollowUp, OpenWork, Receipt, Run, SavedTask } from "./domain";
import type { PlanProgress } from "./sarvam/plan";
import type { AnswerResult } from "./server/engine";

export interface AppState extends OpenWork {
  live: boolean;
  receipts: Receipt[];
  tasks: SavedTask[];
}

export class ApiError extends Error {}

async function request(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError("You seem to be offline. Nothing was executed.");
  }
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  throw new ApiError(body?.error ?? "Something broke on our side. Try again.");
}

const post = (body: unknown = {}): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const run = async (path: string, init?: RequestInit) =>
  ((await (await request(path, init)).json()) as { run: Run }).run;

/** Reads the plan line by line, so the user sees each task as soon as it is written. */
async function plan(body: unknown, onProgress?: (progress: PlanProgress) => void): Promise<Run> {
  const response = await request("/api/runs", post(body));
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const text of lines) {
        const line = JSON.parse(text) as PlanLine;
        if (line.type === "run") return line.run;
        if (line.type === "error") throw new ApiError(line.error);
        onProgress?.(line);
      }
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
  }
  throw new ApiError("The connection dropped while planning. Nothing was executed. Try again.");
}

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const api = {
  state: async () => (await (await request("/api/state")).json()) as AppState,
  erase: () => request("/api/state", { method: "DELETE" }),
  transcribe: async (audio: Blob) => {
    const form = new FormData();
    form.append("audio", audio, "speech");
    const response = await request("/api/transcribe", { method: "POST", body: form });
    return ((await response.json()) as { transcript: string }).transcript;
  },
  readFile: async (file: Blob) => {
    const form = new FormData();
    form.append("file", file, "document");
    const response = await request("/api/documents", { method: "POST", body: form });
    return ((await response.json()) as { text: string }).text;
  },
  start: (
    intention: string,
    document: { name: string; text: string } | undefined,
    onProgress: (progress: PlanProgress) => void,
  ) => plan({ mode: "live", intention, document, timeZone: timeZone() }, onProgress),
  startDemo: (onProgress: (progress: PlanProgress) => void) =>
    plan({ mode: "demo", timeZone: timeZone() }, onProgress),
  letGo: (id: string) => request(`/api/runs/${id}`, { method: "DELETE" }),
  followUp: (id: string, taskId: string, answer: FollowUp["answer"]) =>
    run(`/api/runs/${id}/follow-up`, post({ taskId, answer })),
  get: (id: string) => run(`/api/runs/${id}`),
  approve: (id: string, taskId: string, action: unknown) =>
    run(`/api/runs/${id}/approve`, post({ taskId, action })),
  reply: async (id: string, taskId: string, action: Action, words: string) =>
    (await (await request(`/api/runs/${id}/reply`, post({ taskId, action, words }))).json()) as AnswerResult,
  skip: (id: string, taskId: string) => run(`/api/runs/${id}/skip`, post({ taskId })),
  advance: (id: string) => run(`/api/runs/${id}/advance`, post()),
  finishSprint: (id: string, outcome: string) => run(`/api/runs/${id}/sprint`, post({ outcome })),
  abandonSprint: (id: string) => run(`/api/runs/${id}/sprint`, { method: "DELETE" }),
  speech: async (id: string) => (await request(`/api/runs/${id}/speech`, post())).blob(),
  /** The stored result: a calendar file as text, or the saved action as JSON text. */
  artifact: async (id: string) => {
    const response = await request(`/api/artifacts/${id}`);
    const calendar = response.headers.get("content-type")?.startsWith("text/calendar");
    return calendar ? response.text() : ((await response.json()) as { content: string }).content;
  },
  setTaskDone: (id: string, done: boolean) =>
    request(`/api/tasks/${id}`, { ...post({ done }), method: "PATCH" }),
};

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : "Something went wrong. Try again.";
