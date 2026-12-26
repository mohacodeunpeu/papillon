import { NextResponse } from "next/server";
import { readLanguage } from "@/lib/languages";
import { estimate, reserve } from "@/lib/sarvam/budget";
import { createClient } from "@/lib/sarvam/client";
import { MAX_AUDIO_SECONDS, transcribe } from "@/lib/sarvam/transcribe";
import { EngineError } from "@/lib/engine/engine";
import { getStore, respond, sessionFor } from "@/lib/server/http";

const MAX_BYTES = 4_000_000;
const EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/mpeg": "mp3",
};

export async function POST(request: Request) {
  return respond(async () => {
    const sessionId = await sessionFor(request);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES + 10_000) {
      throw new EngineError("That recording is too large.", 413);
    }
    const form = await request.formData().catch(() => null);
    const audio = form?.get("audio");
    if (!(audio instanceof File) || audio.size === 0) throw new EngineError("No recording was received.", 400);
    if (audio.size > MAX_BYTES) throw new EngineError("That recording is too large.", 413);
    // Browsers send "audio/webm;codecs=opus". Only the container matters here.
    const type = audio.type.split(";")[0]?.trim() ?? "";
    const extension = EXTENSIONS[type];
    if (!extension) throw new EngineError("That audio format is not supported.", 415);

    const language = readLanguage(form?.get("language"));
    const client = createClient();
    await reserve(getStore(), sessionId, "stt", estimate.stt(MAX_AUDIO_SECONDS));
    const transcript = await transcribe(client, new File([audio], `speech.${extension}`, { type }), language);
    return NextResponse.json({ transcript });
  });
}
