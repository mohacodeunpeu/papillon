import { NextResponse } from "next/server";
import { z } from "zod";
import { EngineError, followUp } from "@/lib/server/engine";
import { getStore, readJson, respond, sessionFor } from "@/lib/server/http";

const bodySchema = z.object({ taskId: z.uuid(), answer: z.enum(["happened", "moved"]) });

/** "Did it happen?" for a calendar block whose time has passed. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const body = bodySchema.safeParse(await readJson(request));
    if (!body.success) throw new EngineError("Did it happen, or should it move?", 400);
    const run = await followUp({
      store: getStore(),
      sessionId: await sessionFor(request),
      runId: (await params).id,
      ...body.data,
    });
    return NextResponse.json({ run });
  });
}
