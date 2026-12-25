import { NextResponse } from "next/server";
import { z } from "zod";
import { abandonSprint, EngineError, finishSprint } from "@/lib/server/engine";
import { getStore, readJson, respond, sessionFor } from "@/lib/server/http";

const bodySchema = z.object({ outcome: z.string().trim().min(3).max(500) });

interface Context {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, { params }: Context) {
  return respond(async () => {
    const body = bodySchema.safeParse(await readJson(request));
    if (!body.success) throw new EngineError("Say in a few words what you got done.", 422);
    const run = await finishSprint({
      store: getStore(),
      sessionId: await sessionFor(request),
      runId: (await params).id,
      outcome: body.data.outcome,
    });
    return NextResponse.json({ run });
  });
}

export async function DELETE(request: Request, { params }: Context) {
  return respond(async () => {
    const run = await abandonSprint(getStore(), await sessionFor(request), (await params).id);
    return NextResponse.json({ run });
  });
}
