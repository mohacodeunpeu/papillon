import type { SarvamAIClient } from "sarvamai";
import { z } from "zod";
import type { Proposal } from "../planner";
import { estimate } from "./budget";

/** A task stays unless Sarvam Prism is fairly sure that it adds nothing. */
export const FILLER_BELOW = 0.3;

const responseSchema = z.object({
  answers: z.record(z.string(), z.object({ noul: z.number().min(0).max(1) })),
  usage: z.object({ input_tokens: z.number() }),
});

/**
 * Leaves out tasks that only open, check, send or restate a text the same plan already wrote. In real
 * runs Sarvam 105B kept adding them, whatever the rules said and in every language.
 * This only tidies the plan, so any failure leaves it as it is.
 */
export async function withoutFiller(
  client: SarvamAIClient,
  plan: Proposal,
  input: string,
  onCost?: (inr: number) => void,
): Promise<Proposal> {
  const drafts = plan.tasks.filter(({ action }) => action.tool === "draft_reply");
  const texts = drafts.length > 0 ? drafts : plan.tasks.filter(({ action }) => action.tool === "write_document").slice(0, 1);
  const others = plan.tasks.filter((task) => !texts.includes(task));
  if (texts.length === 0 || others.length === 0) return plan;
  try {
    const response = await client.decisions.create(
      {
        model: "sarvam-prism",
        state: {
          user_said: input,
          finished_texts: texts.map(({ title, action }) => ({ title, text: action.body })),
          other_tasks: Object.fromEntries(others.map(({ title, action }, index) => [`task_${index}`, { title, action }])),
        },
        questions: Object.fromEntries(
          others.map((_, index) => [
            `task_${index}`,
            {
              type: "noul" as const,
              instructions: `finished_texts are already written. Is other_tasks.task_${index} real work of its own beside them?`,
              criteria: {
                true: "It deals with something else the user has to do, studies or prepares something new, or is an appointment or a task the user asked for",
                false: "It only opens, checks, sends, schedules, follows up or thinks about one of finished_texts, or it copies out facts the user already has",
              },
            },
          ]),
        ),
      },
      { timeoutInSeconds: 5, maxRetries: 0 },
    );
    const { answers, usage } = responseSchema.parse(response);
    onCost?.(estimate.decision(usage.input_tokens));
    const own = others.map((_, index) => answers[`task_${index}`]?.noul ?? 1);
    console.info(`[sarvam] real work beside the text: ${own.map((share) => share.toFixed(2)).join(", ")}`);
    const filler = others.filter((_, index) => own[index]! < FILLER_BELOW);
    return { ...plan, tasks: plan.tasks.filter((task) => !filler.includes(task)) };
  } catch (error) {
    console.warn("[sarvam] filler check skipped", error instanceof Error ? error.name : "unknown");
    return plan;
  }
}
