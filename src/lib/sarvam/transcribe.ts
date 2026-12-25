import type { SarvamAIClient } from "sarvamai";
import { z } from "zod";
import type { LanguageCode } from "../languages";
import { SarvamFailure, toFailure } from "./errors";

export const MAX_AUDIO_SECONDS = 30;

const responseSchema = z.object({
  transcript: z.string(),
  request_id: z.string().nullish(),
});

/** Saaras v4, REST endpoint, up to 30 seconds of audio. */
export async function transcribe(client: SarvamAIClient, audio: File, language: LanguageCode): Promise<string> {
  try {
    const response = await client.speechToText.transcribe(
      { file: audio, model: "saaras:v4", mode: "transcribe", language_code: language },
      { timeoutInSeconds: 20, maxRetries: 1 },
    );
    const parsed = responseSchema.safeParse(response);
    if (!parsed.success) throw new SarvamFailure("bad_response", "stt response shape");
    const transcript = parsed.data.transcript.trim();
    if (!transcript) throw new SarvamFailure("no_speech");
    return transcript;
  } catch (error) {
    throw toFailure(error);
  }
}
