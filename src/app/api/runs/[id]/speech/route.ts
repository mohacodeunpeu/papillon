import { estimate, reserve } from "@/lib/sarvam/budget";
import { createClient } from "@/lib/sarvam/client";
import { speak } from "@/lib/sarvam/speak";
import { EngineError, spokenText } from "@/lib/server/engine";
import { getStore, respond, sessionFor } from "@/lib/server/http";

/** Speaks only the text derived from this run, so the route cannot be used as an open TTS proxy. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const sessionId = await sessionFor(request);
    const store = getStore();
    const stored = await store.getRun(sessionId, (await params).id);
    if (!stored) throw new EngineError("That run was not found.", 404);
    if (stored.run.mode === "demo") throw new EngineError("The guided demo has no voice.", 409);
    const text = spokenText(stored.run);
    if (!text) throw new EngineError("There is nothing to say yet.", 409);

    const client = createClient();
    await reserve(store, sessionId, "tts", estimate.tts(text.length));
    const audio = await speak(client, text);
    return new Response(new Uint8Array(audio), {
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, no-store" },
    });
  });
}
