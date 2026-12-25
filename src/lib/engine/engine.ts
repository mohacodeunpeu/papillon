import {
  actionSchema,
  findBlanks,
  MIN_SPRINT_SECONDS,
  type Action,
  type Approval,
  type FollowUp,
  type OpenWork,
  type Receipt,
  type Run,
  type RunMode,
  type Task,
} from "../domain";
import { buildPlan, checkAction, toRawAction, type Proposal } from "../planner";
import { DEFAULT_LANGUAGE, languageOf, type LanguageCode } from "../languages";
import type { Decision } from "../sarvam/decide";
import { transition } from "../state-machine";
import { addDays, fromLocal, toLocal } from "../time";
import { describeResult, execute, verify, type ExecutionContext, type Sprint } from "./executor";
import type { Store, StoredRun } from "./store";

export class EngineError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
    this.name = "EngineError";
  }
}

const updateTask = (run: Run, taskId: string, patch: Partial<Task>): Run => ({
  ...run,
  tasks: run.tasks.map((task) => (task.id === taskId ? { ...task, ...patch } : task)),
});

const nextQueued = (run: Run) => run.tasks.find((task) => task.status === "queued") ?? null;

function offer(run: Run, task: Task): Run {
  return { ...updateTask(run, task.id, { status: "proposed" }), currentTaskId: task.id };
}

/** INPUT to APPROVAL. `propose` is Sarvam 105B, the demo script, or an earlier block that is offered again. */
export async function startRun(options: {
  store: Store;
  sessionId: string;
  mode: RunMode;
  intention: string;
  timeZone: string;
  language?: LanguageCode;
  /** Name of the photo or PDF the words came from. */
  source?: string | null;
  /** What the timeline says about where the plan comes from. */
  reading: string;
  propose: (now: Date) => Promise<Proposal>;
  now?: () => Date;
}): Promise<Run> {
  const clock = options.now ?? (() => new Date());
  const createdAt = clock();
  let run: Run = {
    id: crypto.randomUUID(),
    mode: options.mode,
    state: "INPUT",
    timeZone: options.timeZone,
    language: options.language ?? DEFAULT_LANGUAGE,
    intention: options.intention,
    source: options.source ?? null,
    summary: "",
    tasks: [],
    currentTaskId: null,
    events: [{ state: "INPUT", at: createdAt.toISOString(), detail: "Heard what you said" }],
    receipts: [],
    createdAt: createdAt.toISOString(),
  };

  run = transition(run, "UNDERSTAND", options.reading, clock());
  const proposal = await options.propose(createdAt);

  const plan = buildPlan(proposal, clock(), options.timeZone);
  run = transition(
    { ...run, summary: plan.summary, tasks: plan.tasks },
    "PLAN",
    `Ranked ${plan.tasks.length} ${plan.tasks.length === 1 ? "task" : "tasks"} by urgency, impact and effort`,
    clock(),
  );

  const first = nextQueued(run);
  if (!first) throw new EngineError("No usable task was found in that.", 422);
  run = transition(offer(run, first), "APPROVAL", "Waiting for your approval", clock());
  return (await options.store.createRun(options.sessionId, run)).run;
}

async function load(store: Store, sessionId: string, runId: string): Promise<StoredRun> {
  const stored = await store.getRun(sessionId, runId);
  if (!stored) throw new EngineError("That run was not found.", 404);
  return stored;
}

async function save(store: Store, sessionId: string, run: Run, version: number): Promise<StoredRun> {
  const saved = await store.saveRun(sessionId, run, version);
  if (!saved) throw new EngineError("This was already handled in another tab. Refresh to see it.", 409);
  return saved;
}

function proposedTask(run: Run, taskId: string): Task {
  const task = run.tasks.find((candidate) => candidate.id === taskId);
  if (run.state !== "APPROVAL" || run.currentTaskId !== taskId || task?.status !== "proposed") {
    throw new EngineError("That action is not waiting for approval.", 409);
  }
  return task;
}

/** The permission check. The model has no say here: only the user's approved values are read. */
export function authorize(proposed: Action, approved: unknown, now: Date, timeZone: string): Action {
  const parsed = actionSchema.safeParse(approved);
  if (!parsed.success) {
    throw new EngineError(parsed.error.issues[0]?.message ?? "Those details are not valid.", 422);
  }
  if (parsed.data.tool !== proposed.tool) {
    throw new EngineError("The approved action is not the one that was proposed.", 403);
  }
  const problem = checkAction(parsed.data, now, timeZone);
  if (problem) throw new EngineError(problem, 422);
  const blanks = findBlanks(parsed.data);
  if (blanks.length > 0) throw new EngineError(`Fill in ${blanks.join(", ")} first.`, 422);
  return parsed.data;
}

/** APPROVAL to REPORT, or FAILED. Executes exactly the values the user approved, once. */
export async function approve(options: {
  store: Store;
  sessionId: string;
  runId: string;
  taskId: string;
  action: unknown;
  approval?: Approval;
  now?: () => Date;
}): Promise<Run> {
  const { store, sessionId, runId, taskId } = options;
  const clock = options.now ?? (() => new Date());
  const loaded = await load(store, sessionId, runId);
  const task = proposedTask(loaded.run, taskId);
  const approval = options.approval ?? { method: "button" };
  const approvedAt = clock();
  const action = authorize(task.action, options.action, approvedAt, loaded.run.timeZone);

  const focus = action.tool === "focus_sprint" ? { startedAt: approvedAt.toISOString(), endedAt: null } : null;

  // Claiming the run before doing the work means a double click cannot execute twice.
  const stored = await save(
    store,
    sessionId,
    transition(
      { ...updateTask(loaded.run, taskId, { action }), focus, approval },
      "EXECUTE",
      approval.method === "voice" ? `You said “${approval.words}”` : "You approved it",
      approvedAt,
    ),
    loaded.version,
  );
  // The user carries out a sprint, so the run stays in EXECUTE until they say it is over.
  return focus ? stored.run : settle({ store, sessionId, stored, approvedAt, clock });
}

/** EXECUTE to REPORT, or FAILED. The caller must already have claimed the run. */
async function settle(options: {
  store: Store;
  sessionId: string;
  stored: StoredRun;
  approvedAt: Date;
  clock: () => Date;
  sprint?: Sprint;
}): Promise<Run> {
  const { store, sessionId, approvedAt, clock, sprint } = options;
  let { stored } = options;
  const { id: runId, currentTaskId } = stored.run;
  const task = stored.run.tasks.find((candidate) => candidate.id === currentTaskId);
  if (!task) throw new EngineError("There is no action to finish.", 409);
  const { action, id: taskId } = task;

  const context: ExecutionContext = {
    store,
    sessionId,
    runId,
    timeZone: stored.run.timeZone,
    now: approvedAt,
    sprint,
  };

  const fail = async (detail: string): Promise<Run> => {
    const failed = transition(updateTask(stored.run, taskId, { status: "failed" }), "FAILED", detail, clock());
    return (await save(store, sessionId, failed, stored.version)).run;
  };

  let artifactId: string;
  try {
    artifactId = await execute(action, context);
  } catch {
    return fail("The action could not be completed");
  }
  stored = await save(
    store,
    sessionId,
    transition(stored.run, "VERIFY", "Reading the result back", clock()),
    stored.version,
  );

  let evidence;
  try {
    evidence = await verify(action, artifactId, context);
  } catch {
    return fail("The result could not be read back");
  }
  if (!evidence.checks.every((check) => check.passed)) {
    return fail("The result did not match what you approved");
  }

  const description = describeResult(action, sprint);
  const done = updateTask(stored.run, taskId, { status: "done", result: description.result, evidence });
  const next = nextQueued(done);
  const completedAt = clock();
  const receipt: Receipt = {
    id: crypto.randomUUID(),
    runId,
    taskId,
    mode: done.mode,
    intention: done.intention,
    tool: action.tool,
    ...description,
    evidence,
    approval: done.approval ?? { method: "button" },
    approvedAt: approvedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    next: next ? { taskId: next.id, title: next.title } : null,
  };
  const reported = transition(
    { ...done, focus: null, approval: null, receipts: [...done.receipts, receipt] },
    "REPORT",
    `${evidence.checks.length} of ${evidence.checks.length} checks passed`,
    completedAt,
  );
  return (await save(store, sessionId, reported, stored.version)).run;
}

async function sprinting(store: Store, sessionId: string, runId: string) {
  const stored = await load(store, sessionId, runId);
  const { focus, state } = stored.run;
  if (state !== "EXECUTE" || !focus) throw new EngineError("No sprint is running.", 409);
  return { stored, focus };
}

/** Ends a focus sprint with the user's own account of what they did. */
export async function finishSprint(options: {
  store: Store;
  sessionId: string;
  runId: string;
  outcome: string;
  now?: () => Date;
}): Promise<Run> {
  const { store, sessionId, runId, outcome } = options;
  const clock = options.now ?? (() => new Date());
  const { stored, focus } = await sprinting(store, sessionId, runId);
  if (focus.endedAt) throw new EngineError("This sprint is already ending.", 409);
  const ended = clock();
  if (ended.getTime() - Date.parse(focus.startedAt) < MIN_SPRINT_SECONDS * 1000) {
    throw new EngineError(`Give it at least ${MIN_SPRINT_SECONDS} seconds first.`, 422);
  }
  const endedAt = ended.toISOString();
  const claimed = await save(
    store,
    sessionId,
    { ...stored.run, focus: { ...focus, endedAt } },
    stored.version,
  );
  return settle({
    store,
    sessionId,
    stored: claimed,
    approvedAt: new Date(focus.startedAt),
    clock,
    sprint: { startedAt: focus.startedAt, endedAt, outcome },
  });
}

/** Leaves a sprint without a receipt. The same move can be offered again. */
export async function abandonSprint(store: Store, sessionId: string, runId: string): Promise<Run> {
  const { stored } = await sprinting(store, sessionId, runId);
  const failed = transition({ ...stored.run, focus: null }, "FAILED", "You stopped the sprint");
  return (await save(store, sessionId, failed, stored.version)).run;
}

/** Sets the current proposal aside and offers the next one. */
export async function skip(store: Store, sessionId: string, runId: string, taskId: string): Promise<Run> {
  const { run, version } = await load(store, sessionId, runId);
  proposedTask(run, taskId);
  const next = nextQueued(run);
  if (!next) throw new EngineError("There is nothing else in this plan.", 409);
  const skipped = offer(updateTask(run, taskId, { status: "skipped" }), next);
  return (await save(store, sessionId, skipped, version)).run;
}

/** REPORT to APPROVAL for the next task, or FAILED to APPROVAL to offer the same one again. */
export async function advance(store: Store, sessionId: string, runId: string): Promise<Run> {
  const { run, version } = await load(store, sessionId, runId);
  if (run.state !== "REPORT" && run.state !== "FAILED") {
    throw new EngineError("Finish the current action first.", 409);
  }
  const next =
    run.state === "FAILED" ? run.tasks.find((task) => task.id === run.currentTaskId) : nextQueued(run);
  if (!next) throw new EngineError("There is nothing else in this plan.", 409);
  const offered = transition(offer(run, next), "APPROVAL", "Waiting for your approval");
  return (await save(store, sessionId, offered, version)).run;
}

const WAITING = new Set<Task["status"]>(["proposed", "queued", "failed"]);

/** Sets aside everything still waiting in a plan. Finished actions and their receipts stay. */
export async function letGo(store: Store, sessionId: string, runId: string): Promise<void> {
  const { run, version } = await load(store, sessionId, runId);
  if (run.state === "EXECUTE" || run.state === "VERIFY") {
    throw new EngineError("Finish the current action first.", 409);
  }
  const tasks = run.tasks.map((task) => (WAITING.has(task.status) ? { ...task, status: "skipped" as const } : task));
  await save(store, sessionId, { ...run, tasks, currentTaskId: null }, version);
}

/** When a calendar block is over, or null if the task is not a finished calendar block. */
function blockEnd(run: Run, taskId: string): Date | null {
  const task = run.tasks.find((candidate) => candidate.id === taskId);
  if (task?.status !== "done" || task.action.tool !== "create_event") return null;
  const start = fromLocal(task.action.startLocal, run.timeZone);
  return start && new Date(start.getTime() + task.action.durationMinutes * 60_000);
}

/** What the home page brings back: moves on hold, and blocks whose time has passed. */
export function openWork(runs: Run[], now: Date): OpenWork {
  return {
    held: runs.flatMap((run) => {
      const waiting = run.tasks.filter((task) => WAITING.has(task.status));
      const first = waiting.find((task) => task.id === run.currentTaskId) ?? waiting[0];
      return first ? [{ runId: run.id, mode: run.mode, title: first.title, waiting: waiting.length }] : [];
    }),
    due: runs.flatMap((run) =>
      run.receipts.flatMap((receipt) => {
        const end = receipt.followUp ? null : blockEnd(run, receipt.taskId);
        const action = run.tasks.find((task) => task.id === receipt.taskId)?.action;
        return end && end <= now && action?.tool === "create_event"
          ? [{ runId: run.id, taskId: receipt.taskId, mode: run.mode, title: action.title, startLocal: action.startLocal }]
          : [];
      }),
    ),
  };
}

/**
 * Records whether a calendar block really happened. If it did not, the same block comes back
 * at the next possible day in a new plan, and it needs a new approval like everything else.
 */
export async function followUp(options: {
  store: Store;
  sessionId: string;
  runId: string;
  taskId: string;
  answer: FollowUp["answer"];
  now?: () => Date;
}): Promise<Run> {
  const { store, sessionId, runId, taskId, answer } = options;
  const now = (options.now ?? (() => new Date()))();
  const { run, version } = await load(store, sessionId, runId);
  const receipt = run.receipts.find((candidate) => candidate.taskId === taskId);
  const task = run.tasks.find((candidate) => candidate.id === taskId);
  const end = blockEnd(run, taskId);
  if (!receipt || receipt.followUp || !end || task?.action.tool !== "create_event") {
    throw new EngineError("There is nothing to answer for that one.", 409);
  }
  if (end > now) throw new EngineError("That time has not passed yet.", 409);

  const answered: Run = {
    ...run,
    receipts: run.receipts.map((candidate) =>
      candidate === receipt ? { ...candidate, followUp: { answer, at: now.toISOString() } } : candidate,
    ),
  };
  const saved = await save(store, sessionId, answered, version);
  if (answer === "happened") return saved.run;

  const { action } = task;
  const today = toLocal(now, run.timeZone).slice(0, 10);
  const startLocal = [0, 1, 2]
    .map((days) => `${addDays(today, days)}${action.startLocal.slice(10)}`)
    .find((candidate) => (fromLocal(candidate, run.timeZone)?.getTime() ?? 0) > now.getTime());
  return startRun({
    store,
    sessionId,
    mode: run.mode,
    intention: run.intention,
    source: run.source,
    timeZone: run.timeZone,
    language: run.language,
    reading: "Same block as before, at the next possible day",
    propose: async () => ({
      summary: run.summary,
      tasks: [
        {
          title: task.title,
          intent: task.intent,
          reason: languageOf(run.language).movedReason,
          urgency: task.urgency,
          impact: task.impact,
          effort_minutes: task.effortMinutes,
          deadline: task.deadline ?? "",
          action: toRawAction({ ...action, startLocal: startLocal ?? action.startLocal }),
        },
      ],
    }),
    now: options.now,
  });
}

/** Text for the spoken report. Built from stored facts, so the voice cannot claim more than was verified. */
export function spokenText(run: Run): string | null {
  const { say, when } = languageOf(run.language);
  if (run.state === "APPROVAL") {
    const task = run.tasks.find((candidate) => candidate.id === run.currentTaskId);
    if (!task) return null;
    const move = run.receipts.length > 0 ? say.nextMove : say.firstMove;
    return `${move(task.title, task.reason)} ${task.action.tool === "focus_sprint" ? say.shallWeStart : say.shallI}`;
  }
  if (run.state === "EXECUTE" && run.focus) {
    const action = run.tasks.find((candidate) => candidate.id === run.currentTaskId)?.action;
    if (action?.tool !== "focus_sprint") return null;
    return say.sprintStarts(action.title, action.durationMinutes);
  }
  if (run.state === "REPORT") {
    const receipt = run.receipts.at(-1);
    const action = run.tasks.find((candidate) => candidate.id === receipt?.taskId)?.action;
    if (!receipt || !action) return null;
    const time = action.tool === "create_event" ? when(action.startLocal) : "";
    const result = say.result ? say.result(action, time) : `${receipt.action}. ${receipt.result}`;
    return `${say.done} ${result} ${receipt.next ? say.another : say.last}`;
  }
  return null;
}

export type AnswerResult =
  | { kind: "approved" | "skipped"; run: Run }
  /** A new version for the approval screen. Nothing was executed or saved. */
  | { kind: "changed"; action: Action }
  | { kind: "unclear" };

/**
 * Acts on a spoken answer. Only a confident yes executes, and it goes through the same
 * permission check as the button. A change is offered back and needs its own approval.
 */
export async function answer(options: {
  store: Store;
  sessionId: string;
  runId: string;
  taskId: string;
  action: unknown;
  words: string;
  decide: (words: string, action: Action, language: LanguageCode) => Promise<Decision>;
  revise: (words: string, action: Action, timeZone: string) => Promise<Action>;
  now?: () => Date;
}): Promise<AnswerResult> {
  const { store, sessionId, runId, taskId, words } = options;
  const { run } = await load(store, sessionId, runId);
  const task = proposedTask(run, taskId);
  const shown = actionSchema.safeParse(options.action);
  if (!shown.success || shown.data.tool !== task.action.tool) {
    throw new EngineError("Check the fields first, then answer again.", 422);
  }

  const { reply, probability, english } = await options.decide(words, shown.data, run.language ?? DEFAULT_LANGUAGE);
  switch (reply) {
    case "approve":
      return {
        kind: "approved",
        run: await approve({
          store,
          sessionId,
          runId,
          taskId,
          action: shown.data,
          approval: { method: "voice", words, probability, ...(english && { english }) },
          now: options.now,
        }),
      };
    case "skip":
      return { kind: "skipped", run: await skip(store, sessionId, runId, taskId) };
    case "change":
      return { kind: "changed", action: await options.revise(words, shown.data, run.timeZone) };
    case "unclear":
      return { kind: "unclear" };
  }
}
