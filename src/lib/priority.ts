import { daysBetween } from "./time";

export interface PriorityInput {
  urgency: number;
  impact: number;
  effortMinutes: number;
  deadline: string | null;
  /** The user has to act before this counts: blanks to fill, or only a saved to-do. */
  waitsForUser: boolean;
}

/**
 * Ranks tasks in code so the choice of FIRST MOVE is repeatable and explainable.
 * The model only estimates urgency, impact and effort.
 *
 *   value = mean(urgency, impact) / 5     a near deadline raises urgency
 *   ease  = 60 / (60 + effort)            an hour of effort halves the score
 *   ready = 0.75 when the user still has blanks to fill or gets only a to-do, otherwise 1
 */
export function priorityScore(input: PriorityInput, today: string): number {
  let urgency = input.urgency;
  if (input.deadline) {
    const days = daysBetween(today, input.deadline);
    if (days <= 1) urgency = 5;
    else if (days <= 3) urgency = Math.max(urgency, 4);
    else if (days <= 7) urgency = Math.max(urgency, 3);
  }
  const value = (urgency + input.impact) / 10;
  const ease = 60 / (60 + input.effortMinutes);
  const ready = input.waitsForUser ? 0.75 : 1;
  return Math.round(value * ease * ready * 100);
}
