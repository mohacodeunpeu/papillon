import type { Action, Receipt, Run, SavedTask } from "./domain";
import type { AnswerResult } from "./server/engine";

export interface AppState {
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
  start: (intention: string) => run("/api/runs", post({ mode: "live", intention, timeZone: timeZone() })),
  startDemo: () => run("/api/runs", post({ mode: "demo", timeZone: timeZone() })),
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
  artifact: async (id: string) =>
    ((await (await request(`/api/artifacts/${id}`)).json()) as { content: string }).content,
  setTaskDone: (id: string, done: boolean) =>
    request(`/api/tasks/${id}`, { ...post({ done }), method: "PATCH" }),
};

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : "Something went wrong. Try again.";
