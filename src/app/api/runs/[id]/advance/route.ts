import { NextResponse } from "next/server";
import { advance } from "@/lib/engine/engine";
import { getStore, respond, sessionFor } from "@/lib/server/http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const run = await advance(getStore(), await sessionFor(request), (await params).id);
    return NextResponse.json({ run });
  });
}
