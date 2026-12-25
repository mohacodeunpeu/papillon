import type { Run, RunState } from "./domain";

const TRANSITIONS: Record<RunState, readonly RunState[]> = {
  INPUT: ["UNDERSTAND", "FAILED"],
  UNDERSTAND: ["PLAN", "FAILED"],
  PLAN: ["APPROVAL", "FAILED"],
  APPROVAL: ["EXECUTE"],
  EXECUTE: ["VERIFY", "FAILED"],
  VERIFY: ["REPORT", "FAILED"],
  // A finished move can open the next one, which needs its own approval.
  REPORT: ["APPROVAL"],
  // A failed execution can be offered again. It never re-executes by itself.
  FAILED: ["APPROVAL"],
};

export class IllegalTransitionError extends Error {
  constructor(from: RunState, to: RunState) {
    super(`Illegal transition ${from} -> ${to}`);
    this.name = "IllegalTransitionError";
  }
}

export function canTransition(from: RunState, to: RunState): boolean {
  return TRANSITIONS[from].includes(to);
}

export function transition(run: Run, to: RunState, detail: string, now = new Date()): Run {
  if (!canTransition(run.state, to)) throw new IllegalTransitionError(run.state, to);
  return {
    ...run,
    state: to,
    events: [...run.events, { state: to, at: now.toISOString(), detail }],
  };
}
