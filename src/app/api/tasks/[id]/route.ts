import { NextResponse } from "next/server";
import { z } from "zod";
import { EngineError } from "@/lib/server/engine";
import { getStore, readJson, respond, sessionFor } from "@/lib/server/http";

const bodySchema = z.object({ done: z.boolean() });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const body = bodySchema.safeParse(await readJson(request));
    if (!body.success) throw new EngineError("Send done as true or false.", 400);
    const task = await getStore().setTaskDone(await sessionFor(request), (await params).id, body.data.done);
    if (!task) throw new EngineError("That task was not found.", 404);
    return NextResponse.json({ task });
  });
}
