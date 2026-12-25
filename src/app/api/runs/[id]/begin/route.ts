import { NextResponse } from "next/server";
import { z } from "zod";
import { begin, EngineError } from "@/lib/engine/engine";
import { getStore, readJson, respond, sessionFor } from "@/lib/server/http";

const bodySchema = z.object({ taskId: z.uuid() });

/** The time of a calendar block has come. Offers its work as a sprint, which still needs a yes. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const body = bodySchema.safeParse(await readJson(request));
    if (!body.success) throw new EngineError("Choose what to start.", 400);
    const run = await begin({
      store: getStore(),
      sessionId: await sessionFor(request),
      runId: (await params).id,
      ...body.data,
    });
    return NextResponse.json({ run });
  });
}
