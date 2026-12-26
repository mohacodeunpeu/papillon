import type { SarvamAIClient } from "sarvamai";
import { z } from "zod";
import type { Action } from "../domain";
import { SarvamFailure, toFailure } from "./errors";

export type Reply = "approve" | "skip" | "change" | "unclear";

export interface Decision {
  reply: Reply;
  /** Sarvam Prism's probability for its top answer. */
  probability: number;
}

/** Below this, PAPILLON asks again instead of acting. */
export const DECISION_THRESHOLD = 0.9;

/** A change executes nothing. It comes back to the approval screen, so a likely one is enough. */
export const CHANGE_THRESHOLD = 0.6;

/** Words that make a plain approval doubtful. They block it whatever the model answers. */
const HESITATION =
  /\b(no|not|nope|never|don'?t|do not|wait|stop|cancel|but|except|instead|change|unless|later|maybe|if)\b/i;

const responseSchema = z.object({
  answers: z.object({
    reply: z.object({
      type: z.literal("choice"),
      choice: z.enum(["approve", "skip", "change", "unclear"]),
      probabilities: z.record(z.string(), z.number().min(0).max(1)),
    }),
  }),
});

/** Sarvam Prism classifies the spoken answer. It returns probabilities and generates no text. */
export async function decide(client: SarvamAIClient, words: string, action: Action): Promise<Decision> {
  try {
    const response = await client.decisions.create(
      {
        model: "sarvam-prism",
        state: { proposed_action: action, user_reply: words },
        questions: {
          reply: {
            type: "choice",
            instructions: "The user was asked whether to carry out proposed_action. What does user_reply ask for?",
            criteria: {
              approve: "Clearly agrees to carry out the action exactly as proposed, with no condition",
              skip: "Refuses this action, or asks for a different task",
              change: "Wants this same action with a different detail, such as another time, length or wording",
              unclear: "Is off topic, hesitant, incomplete or a question",
            },
          },
        },
      },
      { timeoutInSeconds: 15, maxRetries: 1 },
    );
    const parsed = responseSchema.safeParse(response);
    if (!parsed.success) throw new SarvamFailure("bad_response", "decision response shape");
    const { choice, probabilities } = parsed.data.answers.reply;
    const probability = probabilities[choice] ?? 0;
    console.info(`[sarvam] decision: ${choice} at ${probability.toFixed(2)}`);
    const threshold = choice === "change" ? CHANGE_THRESHOLD : DECISION_THRESHOLD;
    const doubtful = probability < threshold || (choice === "approve" && HESITATION.test(words));
    return { reply: doubtful ? "unclear" : choice, probability };
  } catch (error) {
    throw toFailure(error);
  }
}
