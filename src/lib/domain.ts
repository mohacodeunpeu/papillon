import { z } from "zod";
import type { LanguageCode } from "./languages";

/** The states a run moves through. Transitions are enforced in state-machine.ts. */
export const RUN_STATES = [
  "INPUT",
  "UNDERSTAND",
  "PLAN",
  "APPROVAL",
  "EXECUTE",
  "VERIFY",
  "REPORT",
  "FAILED",
] as const;
export type RunState = (typeof RUN_STATES)[number];

export type RunMode = "live" | "demo";

export const TOOL_NAMES = ["create_event", "draft_reply", "write_document", "focus_sprint", "create_task"] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export const actionSchema = z.discriminatedUnion("tool", [
  z.strictObject({
    tool: z.literal("create_event"),
    title: z.string().trim().min(1, "Give the event a title.").max(120),
    startLocal: z.string().regex(LOCAL_DATE_TIME, "Pick a start date and time."),
    durationMinutes: z.number().int().min(5, "At least 5 minutes.").max(480, "At most 8 hours."),
    notes: z.string().trim().max(2000),
  }),
  z.strictObject({
    tool: z.literal("draft_reply"),
    to: z.string().trim().max(200),
    subject: z.string().trim().min(1, "Add a subject.").max(200),
    body: z.string().trim().min(1, "The draft is empty.").max(5000),
  }),
  z.strictObject({
    tool: z.literal("write_document"),
    title: z.string().trim().min(1, "Give the document a title.").max(160),
    body: z.string().trim().min(1, "The document is empty.").max(8000),
  }),
  z.strictObject({
    tool: z.literal("focus_sprint"),
    title: z.string().trim().min(1, "Say what the sprint is for.").max(160),
    durationMinutes: z.number().int().min(5, "At least 5 minutes.").max(60, "At most 60 minutes."),
    notes: z.string().trim().max(2000),
  }),
  z.strictObject({
    tool: z.literal("create_task"),
    title: z.string().trim().min(1, "Give the task a title.").max(160),
    notes: z.string().trim().max(2000),
  }),
]);
export type Action = z.infer<typeof actionSchema>;

export type TaskStatus = "queued" | "proposed" | "done" | "skipped" | "failed";

export interface Check {
  label: string;
  passed: boolean;
}

export interface Evidence {
  artifactId: string;
  sha256: string;
  checks: Check[];
}

export interface Task {
  id: string;
  title: string;
  intent: string;
  /** One sentence on why this is worth doing now. */
  reason: string;
  urgency: number;
  impact: number;
  /** Computed by priority.ts, never by the model. */
  priority: number;
  deadline: string | null;
  effortMinutes: number;
  status: TaskStatus;
  approvalRequired: true;
  action: Action;
  result: string | null;
  evidence: Evidence | null;
}

export interface RunEvent {
  state: RunState;
  at: string;
  detail: string;
}

/** How the user said yes. A spoken yes keeps the words and Sarvam Prism's probability. */
export type Approval =
  | { method: "button" }
  /** `english` is the translation that was checked too, when the user spoke another language. */
  | { method: "voice"; words: string; probability: number; english?: string };

/** A sprint is the one action the user carries out. The server keeps both ends of the clock. */
export interface Focus {
  startedAt: string;
  endedAt: string | null;
}

/** Shorter than this, a sprint earns no receipt. */
export const MIN_SPRINT_SECONDS = 20;

/** What the user says about a calendar block once its time has passed. */
export interface FollowUp {
  answer: "happened" | "moved";
  at: string;
}

/** Shown on the home page, so that nothing the user prepared is lost. */
export interface OpenWork {
  /** Plans with a move that is still waiting. */
  held: { runId: string; mode: RunMode; title: string; waiting: number }[];
  /** Calendar blocks that are over and have no answer yet. */
  due: { runId: string; taskId: string; mode: RunMode; title: string; startLocal: string }[];
  /** Calendar blocks of the next day that have not ended, soonest first. */
  soon: {
    runId: string;
    taskId: string;
    mode: RunMode;
    language?: LanguageCode;
    title: string;
    startsAt: string;
    endsAt: string;
    minutes: number;
  }[];
}

/** How long before its start a block can already be started. Calendars often remind people half an hour early. */
export const EARLY_MS = 30 * 60_000;

export interface Receipt {
  id: string;
  runId: string;
  taskId: string;
  mode: RunMode;
  intention: string;
  tool: ToolName;
  action: string;
  result: string;
  evidence: Evidence;
  approval: Approval;
  approvedAt: string;
  completedAt: string;
  next: { taskId: string; title: string } | null;
  followUp?: FollowUp;
}

export interface Run {
  id: string;
  mode: RunMode;
  state: RunState;
  timeZone: string;
  /** What the user speaks. Missing on runs saved before there was a choice. */
  language?: LanguageCode;
  intention: string;
  /** Name of the photo or PDF the plan was made from. The file itself is not kept. */
  source?: string | null;
  /** The calendar block this run carries out, when its time has come. */
  from?: { runId: string; taskId: string } | null;
  summary: string;
  tasks: Task[];
  currentTaskId: string | null;
  /** Set while a focus sprint is running. */
  focus?: Focus | null;
  /** How the action now being executed was approved. */
  approval?: Approval | null;
  events: RunEvent[];
  receipts: Receipt[];
  createdAt: string;
}

export interface SavedTask {
  id: string;
  title: string;
  notes: string;
  done: boolean;
  createdAt: string;
}

export interface ArtifactView {
  id: string;
  tool: ToolName;
  content: string;
}

/** Replaces one blank everywhere it appears in an action. */
export function fillBlank(action: Action, blank: string, value: string): Action {
  return Object.fromEntries(
    Object.entries(action).map(([key, field]) => [
      key,
      typeof field === "string" && key !== "tool" ? field.replaceAll(blank, () => value) : field,
    ]),
  ) as Action;
}

/** Unfilled blanks such as "[your name]" that the user must resolve before approving. */
export function findBlanks(action: Action): string[] {
  const text =
    action.tool === "draft_reply"
      ? `${action.subject}\n${action.body}`
      : `${action.title}\n${action.tool === "write_document" ? action.body : action.notes}`;
  return [...new Set(text.match(/\[[^\]\n]{2,60}\]/g) ?? [])];
}
