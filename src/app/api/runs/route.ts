import { NextResponse } from "next/server";
import { z } from "zod";
import { DEMO_INTENTION, demoProposal } from "@/lib/demo";
import { plannerPrompt } from "@/lib/planner";
import { estimate, reserve } from "@/lib/sarvam/budget";
import { createClient } from "@/lib/sarvam/client";
import { MAX_OUTPUT_TOKENS, propose } from "@/lib/sarvam/plan";
import { EngineError, startRun } from "@/lib/server/engine";
import { getStore, readJson, respond, sessionFor } from "@/lib/server/http";
import { isValidTimeZone } from "@/lib/time";

export const maxDuration = 120;

const timeZone = z.string().max(64).refine(isValidTimeZone);
const bodySchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("demo"), timeZone }),
  z.object({ mode: z.literal("live"), timeZone, intention: z.string().trim().min(3).max(2000) }),
]);

export async function POST(request: Request) {
  return respond(async () => {
    const sessionId = await sessionFor(request);
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) throw new EngineError("Say or type a little more, up to 2,000 characters.", 400);
    const body = parsed.data;
    const store = getStore();

    if (body.mode === "demo") {
      const run = await startRun({
        store,
        sessionId,
        mode: "demo",
        intention: DEMO_INTENTION,
        timeZone: body.timeZone,
        propose: async (now) => demoProposal(now, body.timeZone),
      });
      return NextResponse.json({ run }, { status: 201 });
    }

    const client = createClient();
    // Characters over-count English tokens. Doubled because a bad plan is retried once.
    const inputTokens = plannerPrompt(new Date(), body.timeZone).length + body.intention.length;
    await reserve(store, sessionId, "chat", 2 * estimate.chat(inputTokens, MAX_OUTPUT_TOKENS));
    const run = await startRun({
      store,
      sessionId,
      mode: "live",
      intention: body.intention,
      timeZone: body.timeZone,
      propose: (now) => propose(client, body.intention, now, body.timeZone),
    });
    return NextResponse.json({ run }, { status: 201 });
  });
}
