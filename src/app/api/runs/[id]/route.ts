import { NextResponse } from "next/server";
import { EngineError, letGo } from "@/lib/engine/engine";
import { getStore, respond, sessionFor } from "@/lib/server/http";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const stored = await getStore().getRun(await sessionFor(request), (await params).id);
    if (!stored) throw new EngineError("That run was not found.", 404);
    return NextResponse.json({ run: stored.run });
  });
}

/** Lets go of the moves still on hold in this plan. Receipts stay. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    await letGo(getStore(), await sessionFor(request), (await params).id);
    return NextResponse.json({ ok: true });
  });
}
