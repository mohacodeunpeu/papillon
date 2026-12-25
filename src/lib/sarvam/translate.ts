import type { SarvamAIClient } from "sarvamai";
import { z } from "zod";
import type { LanguageCode } from "../languages";
import { SarvamFailure, toFailure } from "./errors";

const responseSchema = z.object({ translated_text: z.string().trim().min(1) });

/** Mayura's limit for one request. Spoken answers are cut far below it by the route. */
export const MAX_TRANSLATION = 1000;

/** Mayura, which handles everyday and mixed speech. Used to check a spoken answer a second time. */
export async function toEnglish(client: SarvamAIClient, words: string, from: LanguageCode): Promise<string> {
  try {
    const response = await client.text.translate(
      {
        input: words.slice(0, MAX_TRANSLATION),
        source_language_code: from,
        target_language_code: "en-IN",
        model: "mayura:v1",
      },
      { timeoutInSeconds: 15, maxRetries: 1 },
    );
    const parsed = responseSchema.safeParse(response);
    if (!parsed.success) throw new SarvamFailure("bad_response", "translation response shape");
    return parsed.data.translated_text;
  } catch (error) {
    throw toFailure(error);
  }
}
