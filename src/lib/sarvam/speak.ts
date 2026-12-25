import type { SarvamAI, SarvamAIClient } from "sarvamai";
import { z } from "zod";
import { SarvamFailure, toFailure } from "./errors";

const responseSchema = z.object({ audios: z.array(z.string().min(1)).min(1) });

/** Bulbul v4 Flash, REST endpoint. Returns MP3 bytes. */
export async function speak(client: SarvamAIClient, text: string): Promise<Buffer> {
  try {
    const response = await client.textToSpeech.convert(
      {
        text: text.slice(0, 2500),
        language_code: "en-IN",
        model: "bulbul:v4-flash",
        // The API rejects unknown speakers with a 400, so an invalid setting fails visibly.
        speaker: (process.env.SARVAM_SPEAKER || "aparna_en_companion") as SarvamAI.TextToSpeechSpeaker,
        output_audio_codec: "mp3",
        speech_sample_rate: 24000,
      },
      { timeoutInSeconds: 20, maxRetries: 1 },
    );
    const parsed = responseSchema.safeParse(response);
    if (!parsed.success) throw new SarvamFailure("bad_response", "tts response shape");
    return Buffer.from(parsed.data.audios.join(""), "base64");
  } catch (error) {
    throw toFailure(error);
  }
}
