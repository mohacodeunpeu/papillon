import type { SarvamAIClient } from "sarvamai";
import { z } from "zod";
import type { Action } from "../domain";
import { SarvamFailure, toFailure } from "./errors";

export type Reply = "approve" | "skip" | "change" | "unclear";

export interface Decision {
  reply: Reply;
  /** Sarvam Prism's probability for its top answer. */
  probability: number;
  /** What the answer means in English, when it was given in another language. */
  english?: string;
}

/** Below this, PAPILLON asks again instead of acting. */
export const DECISION_THRESHOLD = 0.9;

/** A change executes nothing. It comes back to the approval screen, so a likely one is enough. */
export const CHANGE_THRESHOLD = 0.6;

/**
 * Words that make a plain approval doubtful. They block it whatever the model answers. All lists
 * apply to every answer, because people mix languages and Hindi is often written in Latin letters.
 */
const DOUBTFUL_WORDS = [
  "no|not|nope|never|don['’]?t|do not|wait|stop|cancel|but|except|instead|change|unless|later|maybe|if",
  // No, do not, wait, stop, cancel.
  "नहीं|नही|नहि|ना|न|मत|रुको|रुकिए|रुकिये|रुकें|रुक|ठहरो|ठहरिए|ठहरें|बंद|रद्द|कैंसल|कैंसिल|छोड़ो|छोड़|स्टॉप|वेट|नो|नॉट",
  // But, except, instead, if, otherwise.
  "लेकिन|मगर|पर|परंतु|परन्तु|किंतु|किन्तु|बल्कि|सिवाय|बजाय|अगर|यदि|वरना|बट",
  // Maybe, later, first, tomorrow, change, think.
  "शायद|बाद|पहले|कल|बदलो|बदल|बदलकर|बदलिए|बदलें|चेंज|सोचने|सोचता|सोचती|सोचूँगा|सोचूँगी|पता",
  "nahi|nahin|nahee|mat|ruko|rukiye|thehro|band|radd|chhodo|chodo|lekin|magar|par|agar|yadi|varna|shayad|baad|pehle|kal|badlo|badal|badalkar",
];
/** \b only knows Latin letters, so the word edges are spelled out. NFC, because ड़ has two encodings. */
const HESITATION = new RegExp(`(?<![\\p{L}\\p{M}])(?:${DOUBTFUL_WORDS.join("|").normalize("NFC")})(?![\\p{L}\\p{M}])`, "iu");

const responseSchema = z.object({
  answers: z.object({
    reply: z.object({
      type: z.literal("choice"),
      choice: z.enum(["approve", "skip", "change", "unclear"]),
      probabilities: z.record(z.string(), z.number().min(0).max(1)),
    }),
  }),
});

/**
 * Sarvam Prism classifies the spoken answer. It returns probabilities and generates no text.
 * With a translation, a yes has to hold in both languages: Prism reads both, and a hesitant
 * word in either of them blocks it.
 */
export async function decide(
  client: SarvamAIClient,
  words: string,
  action: Action,
  english?: string,
): Promise<Decision> {
  try {
    const response = await client.decisions.create(
      {
        model: "sarvam-prism",
        state: {
          proposed_action: action,
          user_reply: words,
          ...(english && { user_reply_in_english: english }),
        },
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
    const doubtful = probability < threshold || (choice === "approve" && HESITATION.test(`${words}\n${english ?? ""}`.normalize("NFC")));
    return { reply: doubtful ? "unclear" : choice, probability, ...(english && { english }) };
  } catch (error) {
    throw toFailure(error);
  }
}
