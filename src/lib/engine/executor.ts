import { MIN_SPRINT_SECONDS, type Action, type Check, type Evidence, type SavedTask } from "../domain";
import { buildIcs, parseIcs } from "../ics";
import { describeLocal, fromLocal } from "../time";
import type { Store } from "./store";

export interface ExecutionContext {
  store: Store;
  sessionId: string;
  runId: string;
  timeZone: string;
  now: Date;
  /** Address of this PAPILLON, so that a calendar entry can lead back to the work. */
  site?: string;
  /** Present only when a focus sprint has just ended. */
  sprint?: Sprint;
}

export interface Sprint {
  startedAt: string;
  endedAt: string;
  /** What the user says they did. PAPILLON reports it as their words, not as a fact it checked. */
  outcome: string;
}

const sprintSeconds = (sprint: Sprint) =>
  Math.round((Date.parse(sprint.endedAt) - Date.parse(sprint.startedAt)) / 1000);

function describeDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return [minutes > 0 && `${minutes} min`, (rest > 0 || minutes === 0) && `${rest} s`].filter(Boolean).join(" ");
}

/** Web Crypto, because this file runs on the server and, for the guided demo, in the browser. */
async function sha256(content: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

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
      url: context.site,
    });
  } else if (action.tool === "focus_sprint") {
    if (!context.sprint) throw new Error("Sprint has not ended");
    content = JSON.stringify({ ...action, ...context.sprint });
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
    sha256: await sha256(content),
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
  const digest = await sha256(content);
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
    if (context.site) checks.push({ label: "Leads back here when it is time", passed: event?.url === context.site });
  } else if (action.tool === "focus_sprint") {
    const { sprint } = context;
    checks.push(
      {
        label: "Start and end timed by PAPILLON",
        passed: sprint !== undefined && sprintSeconds(sprint) >= MIN_SPRINT_SECONDS,
      },
      { label: "Your own account is on record", passed: content === JSON.stringify({ ...action, ...sprint }) },
    );
  } else if (action.tool === "draft_reply" || action.tool === "write_document") {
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
export function describeResult(action: Action, sprint?: Sprint): { action: string; result: string } {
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
    case "write_document":
      return {
        action: `Document written: ${action.title}`,
        result: "The full text is saved. You can copy it or download it.",
      };
    case "focus_sprint":
      return {
        action: `Sprint finished: ${action.title}`,
        result: sprint
          ? `You worked for ${describeDuration(sprintSeconds(sprint))}. In your words: “${sprint.outcome}”`
          : "The sprint has started.",
      };
    case "create_task":
      return {
        action: `Task saved: ${action.title}`,
        result: "It is on your list.",
      };
  }
}
