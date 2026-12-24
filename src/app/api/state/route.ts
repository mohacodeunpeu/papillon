import { NextResponse } from "next/server";
import { isConfigured } from "@/lib/sarvam/client";
import { getStore, respond, sessionFor } from "@/lib/server/http";

export async function GET(request: Request) {
  return respond(async () => {
    const sessionId = await sessionFor(request);
    const store = getStore();
    const [receipts, tasks] = await Promise.all([store.listReceipts(sessionId), store.listTasks(sessionId)]);
    return NextResponse.json({ live: isConfigured(), receipts, tasks });
  });
}

export async function DELETE(request: Request) {
  return respond(async () => {
    await getStore().deleteSession(await sessionFor(request));
    return NextResponse.json({ ok: true });
  });
}
