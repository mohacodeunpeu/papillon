import { createHash } from "node:crypto";
import type { Action, Check, Evidence, SavedTask } from "../domain";
import { buildIcs, parseIcs } from "../ics";
import { describeLocal, fromLocal } from "../time";
import type { Store } from "./store";

export interface ExecutionContext {
  store: Store;
  sessionId: string;
  runId: string;
  timeZone: string;
  now: Date;
}

const sha256 = (content: string) => createHash("sha256").update(content).digest("hex");

/** Performs the approved action. It only writes inside this app and never sends anything. */
export async function execute(action: Action, context: ExecutionContext): Promise<string> {
  const id = crypto.randomUUID();
  let content: string;

  if (action.tool === "create_event") {
    const start = fromLocal(action.startLocal, context.timeZone);
    if (!start) throw new Error("Unresolvable start time");
    content = buildIcs({
      uid: `${id}@papillon`,
      title: action.title,
      notes: action.notes,
      start,
      end: new Date(start.getTime() + action.durationMinutes * 60_000),
      stamp: context.now,
    });
  } else {
    content = JSON.stringify(action);
    if (action.tool === "create_task") {
      await context.store.putTask(context.sessionId, {
        id,
        title: action.title,
        notes: action.notes,
        done: false,
        createdAt: context.now.toISOString(),
      });
    }
  }

  await context.store.putArtifact(context.sessionId, {
    id,
    runId: context.runId,
    tool: action.tool,
    content,
    sha256: sha256(content),
  });
  return id;
}

/** Reads the result back from storage and compares it with what the user approved. */
export async function verify(
  action: Action,
  artifactId: string,
  context: ExecutionContext,
): Promise<Evidence> {
  const stored = await context.store.getArtifact(context.sessionId, artifactId);
  const content = stored?.content ?? "";
  const digest = sha256(content);
  const checks: Check[] = [
    { label: "Saved and read back", passed: stored !== null && digest === stored.sha256 },
  ];

  if (action.tool === "create_event") {
    const event = parseIcs(content);
    const start = fromLocal(action.startLocal, context.timeZone);
    checks.push(
      { label: "Calendar file is readable", passed: event !== null },
      { label: "Title matches your approval", passed: event?.title === action.title },
      {
        label: "Start time matches your approval",
        passed: start !== null && event?.start.getTime() === start.getTime(),
      },
      {
        label: "Duration matches your approval",
        passed:
          event !== null &&
          event.end.getTime() - event.start.getTime() === action.durationMinutes * 60_000,
      },
    );
  } else if (action.tool === "draft_reply") {
    checks.push({ label: "Text matches your approval", passed: content === JSON.stringify(action) });
  } else {
    const task: SavedTask | null = await context.store.getTask(context.sessionId, artifactId);
    checks.push({
      label: "On your list, as approved",
      passed: task !== null && task.title === action.title && task.notes === action.notes && !task.done,
    });
  }
  return { artifactId, sha256: digest, checks };
}

/** States only what the tool did. "Saved" is never described as "sent". */
export function describeResult(action: Action): { action: string; result: string } {
  switch (action.tool) {
    case "create_event":
      return {
        action: `Calendar block created: ${action.title}`,
        result: `${describeLocal(action.startLocal)}, ${action.durationMinutes} minutes. The calendar file is ready to add.`,
      };
    case "draft_reply":
      return {
        action: `Reply written: ${action.subject}`,
        result: "Your reply is saved and ready to send. It has not been sent.",
      };
    case "create_task":
      return {
        action: `Task saved: ${action.title}`,
        result: "It is on your list.",
      };
  }
}
