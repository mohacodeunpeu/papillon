import type { PlanLine } from "@/app/api/runs/route";
import { DEMO_INTENTION, demoProposal } from "./demo";
import type { Action, FollowUp, OpenWork, Receipt, Run, SavedTask } from "./domain";
import { DeviceStore } from "./engine/device-store";
import * as engine from "./engine/engine";
import type { LanguageCode } from "./languages";
import type { PlanProgress } from "./sarvam/plan";

type Saved = OpenWork & { receipts: Receipt[]; tasks: SavedTask[] };

export interface AppState extends Saved {
  live: boolean;
  /** Set when today's Sarvam budget is used up: the moment it comes back. */
  liveAgainAt: string | null;
  /** Set when the server could not be reached. The guided demo still works. */
  problem: string | null;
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

/** What the user can do with a run, wherever it is kept. */
interface Backend {
  state(): Promise<Saved>;
  erase(): Promise<unknown>;
  letGo(id: string): Promise<unknown>;
  followUp(id: string, taskId: string, answer: FollowUp["answer"]): Promise<Run>;
  begin(id: string, taskId: string): Promise<Run>;
  get(id: string): Promise<Run>;
  approve(id: string, taskId: string, action: unknown): Promise<Run>;
  skip(id: string, taskId: string): Promise<Run>;
  advance(id: string): Promise<Run>;
  finishSprint(id: string, outcome: string): Promise<Run>;
  abandonSprint(id: string): Promise<Run>;
  /** The stored result: a calendar file as text, or the saved action as JSON text. */
  artifact(id: string): Promise<string>;
  setTaskDone(id: string, done: boolean): Promise<unknown>;
}

const server = {
  state: async () => (await (await request("/api/state")).json()) as Saved & Pick<AppState, "live" | "liveAgainAt">,
  erase: () => request("/api/state", { method: "DELETE" }),
  letGo: (id) => request(`/api/runs/${id}`, { method: "DELETE" }),
  followUp: (id, taskId, answer) => run(`/api/runs/${id}/follow-up`, post({ taskId, answer })),
  begin: (id, taskId) => run(`/api/runs/${id}/begin`, post({ taskId })),
  get: (id) => run(`/api/runs/${id}`),
  approve: (id, taskId, action) => run(`/api/runs/${id}/approve`, post({ taskId, action })),
  skip: (id, taskId) => run(`/api/runs/${id}/skip`, post({ taskId })),
  advance: (id) => run(`/api/runs/${id}/advance`, post()),
  finishSprint: (id, outcome) => run(`/api/runs/${id}/sprint`, post({ outcome })),
  abandonSprint: (id) => run(`/api/runs/${id}/sprint`, { method: "DELETE" }),
  artifact: async (id) => {
    const response = await request(`/api/artifacts/${id}`);
    const calendar = response.headers.get("content-type")?.startsWith("text/calendar");
    return calendar ? response.text() : ((await response.json()) as { content: string }).content;
  },
  setTaskDone: (id, done) => request(`/api/tasks/${id}`, { ...post({ done }), method: "PATCH" }),
} satisfies Backend;

/** The guided demo runs the same engine in this browser, so it needs no key, database or connection. */
const store = new DeviceStore(() => localStorage);
const sessionId = "demo";
const found = <T>(value: T | null): T => {
  if (!value) throw new ApiError("That was not found on this device.");
  return value;
};

const device: Backend = {
  state: async () => {
    const runs = await store.listRuns(sessionId);
    return {
      receipts: runs.flatMap((item) => item.receipts),
      tasks: await store.listTasks(sessionId),
      ...engine.openWork(runs, new Date()),
    };
  },
  erase: () => store.deleteSession(sessionId),
  letGo: (id) => engine.letGo(store, sessionId, id),
  followUp: (runId, taskId, answer) => engine.followUp({ store, sessionId, runId, taskId, answer }),
  begin: (runId, taskId) => engine.begin({ store, sessionId, runId, taskId }),
  get: async (id) => found(await store.getRun(sessionId, id)).run,
  approve: (runId, taskId, action) => engine.approve({ store, sessionId, runId, taskId, action, site: `${location.origin}/` }),
  skip: (id, taskId) => engine.skip(store, sessionId, id, taskId),
  advance: (id) => engine.advance(store, sessionId, id),
  finishSprint: (runId, outcome) => engine.finishSprint({ store, sessionId, runId, outcome }),
  abandonSprint: (id) => engine.abandonSprint(store, sessionId, id),
  artifact: async (id) => found(await store.getArtifact(sessionId, id)).content,
  setTaskDone: (id, done) => store.setTaskDone(sessionId, id, done),
};

const keeperOf = (id: string) => (store.holds(sessionId, id) ? device : server);

export const api = {
  state: async (): Promise<AppState> => {
    const here = await device.state();
    try {
      const there = await server.state();
      return {
        live: there.live,
        liveAgainAt: there.liveAgainAt,
        problem: null,
        receipts: [...here.receipts, ...there.receipts].sort((a, b) => b.completedAt.localeCompare(a.completedAt)),
        tasks: [...there.tasks, ...here.tasks],
        held: [...there.held, ...here.held],
        due: [...there.due, ...here.due],
        soon: [...there.soon, ...here.soon].sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
      };
    } catch (error) {
      return { ...here, live: false, liveAgainAt: null, problem: messageOf(error) };
    }
  },
  erase: async () => {
    await server.erase();
    await device.erase();
  },
  transcribe: async (audio: Blob, language: LanguageCode) => {
    const form = new FormData();
    form.append("language", language);
    form.append("audio", audio, "speech");
    const response = await request("/api/transcribe", { method: "POST", body: form });
    return ((await response.json()) as { transcript: string }).transcript;
  },
  readFile: async (file: Blob, language: LanguageCode) => {
    const form = new FormData();
    form.append("language", language);
    form.append("file", file, "document");
    const response = await request("/api/documents", { method: "POST", body: form });
    return ((await response.json()) as { text: string }).text;
  },
  start: (
    intention: string,
    document: { name: string; text: string } | undefined,
    language: LanguageCode,
    onProgress: (progress: PlanProgress) => void,
  ) => plan({ intention, document, language, timeZone: timeZone() }, onProgress),
  startDemo: (onProgress: (progress: PlanProgress) => void) =>
    engine.startRun({
      store,
      sessionId,
      mode: "demo",
      intention: DEMO_INTENTION,
      timeZone: timeZone(),
      reading: "Using the demo script",
      propose: async (now) => {
        const proposal = demoProposal(now, timeZone());
        onProgress({ summary: proposal.summary, titles: proposal.tasks.map((task) => task.title) });
        return proposal;
      },
    }),
  letGo: (id: string) => keeperOf(id).letGo(id),
  followUp: (id: string, taskId: string, answer: FollowUp["answer"]) => keeperOf(id).followUp(id, taskId, answer),
  /** "Start now" names the work and its end, so that tap is the yes. It takes the same path as any approval. */
  startOnTime: async (id: string, taskId: string) => {
    const keeper = keeperOf(id);
    const run = await keeper.begin(id, taskId);
    const task = run.tasks.find((candidate) => candidate.id === run.currentTaskId);
    return run.state === "APPROVAL" && task ? keeper.approve(run.id, task.id, task.action) : run;
  },
  get: (id: string) => keeperOf(id).get(id),
  approve: (id: string, taskId: string, action: unknown) => keeperOf(id).approve(id, taskId, action),
  reply: async (id: string, taskId: string, action: Action, words: string) =>
    (await (await request(`/api/runs/${id}/reply`, post({ taskId, action, words }))).json()) as engine.AnswerResult,
  skip: (id: string, taskId: string) => keeperOf(id).skip(id, taskId),
  advance: (id: string) => keeperOf(id).advance(id),
  finishSprint: (id: string, outcome: string) => keeperOf(id).finishSprint(id, outcome),
  abandonSprint: (id: string) => keeperOf(id).abandonSprint(id),
  speech: async (id: string) => (await request(`/api/runs/${id}/speech`, post())).blob(),
  artifact: (id: string) => keeperOf(id).artifact(id),
  setTaskDone: (id: string, done: boolean) => keeperOf(id).setTaskDone(id, done),
};

export const messageOf = (error: unknown) =>
  error instanceof ApiError || error instanceof engine.EngineError
    ? error.message
    : "Something went wrong. Try again.";
