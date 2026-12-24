import {
  actionSchema,
  findBlanks,
  type Action,
  type Approval,
  type Receipt,
  type Run,
  type RunMode,
  type Task,
} from "../domain";
import { buildPlan, checkAction, type Proposal } from "../planner";
import type { Decision } from "../sarvam/decide";
import { transition } from "../state-machine";
import { describeResult, execute, verify, type ExecutionContext } from "./executor";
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

/** INPUT to APPROVAL. `propose` is Sarvam 105B in live mode and a fixture in the guided demo. */
export async function startRun(options: {
  store: Store;
  sessionId: string;
  mode: RunMode;
  intention: string;
  timeZone: string;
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
    intention: options.intention,
    summary: "",
    tasks: [],
    currentTaskId: null,
    events: [{ state: "INPUT", at: createdAt.toISOString(), detail: "Heard what you said" }],
    receipts: [],
    createdAt: createdAt.toISOString(),
  };

  run = transition(
    run,
    "UNDERSTAND",
    options.mode === "live" ? "Reading it with Sarvam 105B" : "Using the demo script",
    clock(),
  );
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

  // Claiming the run before doing the work means a double click cannot execute twice.
  let stored = await save(
    store,
    sessionId,
    transition(
      updateTask(loaded.run, taskId, { action }),
      "EXECUTE",
      approval.method === "voice" ? `You said “${approval.words}”` : "You approved it",
      approvedAt,
    ),
    loaded.version,
  );

  const context: ExecutionContext = {
    store,
    sessionId,
    runId,
    timeZone: stored.run.timeZone,
    now: approvedAt,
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

  const description = describeResult(action);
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
    approval,
    approvedAt: approvedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    next: next ? { taskId: next.id, title: next.title } : null,
  };
  const reported = transition(
    { ...done, receipts: [...done.receipts, receipt] },
    "REPORT",
    `${evidence.checks.length} of ${evidence.checks.length} checks passed`,
    completedAt,
  );
  return (await save(store, sessionId, reported, stored.version)).run;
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

/** Text for the spoken report. Built from stored facts, so the voice cannot claim more than was verified. */
export function spokenText(run: Run): string | null {
  if (run.state === "APPROVAL") {
    const task = run.tasks.find((candidate) => candidate.id === run.currentTaskId);
    if (!task) return null;
    const label = run.receipts.length > 0 ? "next" : "first";
    return `Your ${label} move: ${task.title}. ${task.reason} Shall I do it?`;
  }
  if (run.state === "REPORT") {
    const receipt = run.receipts.at(-1);
    if (!receipt) return null;
    const next = receipt.next ? ` Next, when you are ready: ${receipt.next.title}.` : " That was the last one.";
    return `Done, and checked. ${receipt.action}. ${receipt.result}${next}`;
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
  decide: (words: string, action: Action) => Promise<Decision>;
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

  const { reply, probability } = await options.decide(words, shown.data);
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
          approval: { method: "voice", words, probability },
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
