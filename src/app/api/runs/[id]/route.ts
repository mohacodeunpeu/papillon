import { NextResponse } from "next/server";
import { EngineError } from "@/lib/server/engine";
import { getStore, respond, sessionFor } from "@/lib/server/http";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const stored = await getStore().getRun(await sessionFor(request), (await params).id);
    if (!stored) throw new EngineError("That run was not found.", 404);
    return NextResponse.json({ run: stored.run });
  });
}
