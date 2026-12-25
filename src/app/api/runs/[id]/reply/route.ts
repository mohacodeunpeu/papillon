import { NextResponse } from "next/server";
import { z } from "zod";
import { DEFAULT_LANGUAGE } from "@/lib/languages";
import { revisionPrompt } from "@/lib/planner";
import { estimate, meter, reserve } from "@/lib/sarvam/budget";
import { createClient } from "@/lib/sarvam/client";
import { decide } from "@/lib/sarvam/decide";
import { MAX_REVISION_TOKENS, revise } from "@/lib/sarvam/plan";
import { toEnglish } from "@/lib/sarvam/translate";
import { answer, EngineError } from "@/lib/engine/engine";
import { getStore, readJson, respond, sessionFor, siteOf } from "@/lib/server/http";

export const maxDuration = 60;

const bodySchema = z.object({
  taskId: z.uuid(),
  action: z.unknown(),
  words: z.string().trim().min(1).max(600),
});

/** A spoken answer to "Shall I do it?": yes, no, or a change to the prepared action. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const sessionId = await sessionFor(request);
    const body = bodySchema.safeParse(await readJson(request));
    if (!body.success) throw new EngineError("Your answer was not received. Try again.", 400);
    const store = getStore();
    const client = createClient();
    // One token per character is a safe over-estimate.
    const size = JSON.stringify(body.data).length + 1500;

    const result = await answer({
      store,
      sessionId,
      runId: (await params).id,
      site: siteOf(request),
      ...body.data,
      decide: async (words, action, language) => {
        let english: string | undefined;
        if (language !== DEFAULT_LANGUAGE) {
          await reserve(store, sessionId, "translation", estimate.translation(words.length));
          english = await toEnglish(client, words, language);
        }
        await reserve(store, sessionId, "decision", estimate.decision(size + (english?.length ?? 0)));
        return decide(client, words, action, english);
      },
      revise: async (words, action, timeZone, english) => {
        const now = new Date();
        const input = revisionPrompt(now, timeZone).length + size + (english?.length ?? 0);
        // Two tries, because an edit that changes nothing is asked for once more.
        const spend = await meter(store, sessionId, "chat", 2, estimate.chat(input, MAX_REVISION_TOKENS));
        return spend((onCost) => revise(client, action, words, now, timeZone, english, onCost));
      },
    });
    return NextResponse.json(result);
  });
}
