import { z } from "zod";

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

export const TOOL_NAMES = ["create_event", "draft_reply", "create_task"] as const;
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
export type Approval = { method: "button" } | { method: "voice"; words: string; probability: number };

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
}

export interface Run {
  id: string;
  mode: RunMode;
  state: RunState;
  timeZone: string;
  intention: string;
  summary: string;
  tasks: Task[];
  currentTaskId: string | null;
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

/** Unfilled blanks such as "[your name]" that the user must resolve before approving. */
export function findBlanks(action: Action): string[] {
  const text =
    action.tool === "draft_reply"
      ? `${action.subject}\n${action.body}`
      : `${action.title}\n${action.notes}`;
  return [...new Set(text.match(/\[[^\]\n]{2,60}\]/g) ?? [])];
}
