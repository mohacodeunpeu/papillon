import { NextResponse } from "next/server";
import { z } from "zod";
import { approve, EngineError } from "@/lib/engine/engine";
import { getStore, readJson, respond, sessionFor, siteOf } from "@/lib/server/http";

// The action itself is validated by the engine's permission check.
const bodySchema = z.object({ taskId: z.uuid(), action: z.unknown() });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const body = bodySchema.safeParse(await readJson(request));
    if (!body.success) throw new EngineError("The approval was incomplete.", 400);
    const run = await approve({
      store: getStore(),
      sessionId: await sessionFor(request),
      runId: (await params).id,
      site: siteOf(request),
      ...body.data,
    });
    return NextResponse.json({ run });
  });
}
