import type { SarvamAI, SarvamAIClient } from "sarvamai";
import { z } from "zod";
import { checkFacts } from "../facts";
import { isWrittenIn, usesScript, type LanguageCode } from "../languages";
import type { Proposal } from "../planner";
import { estimate } from "./budget";
import { SarvamFailure, toFailure } from "./errors";

const responseSchema = z.object({ translated_text: z.string().trim().min(1) });

/** Mayura's limit for one request. Spoken answers are cut far below it by the route. */
export const MAX_TRANSLATION = 1000;

/** Mayura, which handles everyday and mixed speech. */
async function translate(
  client: SarvamAIClient,
  words: string,
  from: SarvamAI.TranslateSourceLanguage,
  to: LanguageCode,
  options: { timeoutInSeconds: number; maxRetries: number },
): Promise<string> {
  try {
    const response = await client.text.translate(
      {
        input: words.slice(0, MAX_TRANSLATION),
        source_language_code: from,
        target_language_code: to,
        model: "mayura:v1",
      },
      options,
    );
    const parsed = responseSchema.safeParse(response);
    if (!parsed.success) throw new SarvamFailure("bad_response", "translation response shape");
    return parsed.data.translated_text;
  } catch (error) {
    throw toFailure(error);
  }
}

/** Used to check a spoken answer a second time. */
export const toEnglish = (client: SarvamAIClient, words: string, from: LanguageCode) =>
  translate(client, words, from, "en-IN", { timeoutInSeconds: 15, maxRetries: 1 });

/**
 * Gives a letter a subject in its own language. In real runs Sarvam 105B wrote an English subject above
 * a letter in Hindi, Bengali, Tamil or Telugu, and did it again when it was asked for another one.
 * A letter that is not in the user's language was asked for that way, so it is left alone.
 */
export async function withNativeSubjects(
  client: SarvamAIClient,
  plan: Proposal,
  language: LanguageCode,
  now: Date,
  onCost?: (inr: number) => void,
): Promise<Proposal> {
  const tasks = plan.tasks.map(async (task) => {
    const { subject, body } = task.action;
    if (!subject || !isWrittenIn(language, body) || usesScript(language, subject)) return task;
    try {
      onCost?.(estimate.translation(subject.length));
      const translated = await translate(client, subject, "auto", language, { timeoutInSeconds: 5, maxRetries: 0 });
      const action = { ...task.action, subject: translated };
      const safe = usesScript(language, translated) && checkFacts(action, JSON.stringify(task.action), now).strangers.length === 0;
      return safe ? { ...task, action } : task;
    } catch (error) {
      console.warn("[sarvam] a subject was not translated", error instanceof SarvamFailure ? error.code : "unknown");
      return task;
    }
  });
  return { ...plan, tasks: await Promise.all(tasks) };
}
