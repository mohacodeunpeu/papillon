import { NextResponse } from "next/server";
import { z } from "zod";
import { EngineError, skip } from "@/lib/engine/engine";
import { getStore, readJson, respond, sessionFor } from "@/lib/server/http";

const bodySchema = z.object({ taskId: z.uuid() });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const body = bodySchema.safeParse(await readJson(request));
    if (!body.success) throw new EngineError("Which action should be skipped?", 400);
    const run = await skip(getStore(), await sessionFor(request), (await params).id, body.data.taskId);
    return NextResponse.json({ run });
  });
}
