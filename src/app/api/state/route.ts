import { NextResponse } from "next/server";
import { isConfigured } from "@/lib/sarvam/client";
import { openWork } from "@/lib/server/engine";
import { getStore, respond, sessionFor } from "@/lib/server/http";

export async function GET(request: Request) {
  return respond(async () => {
    const sessionId = await sessionFor(request);
    const store = getStore();
    const [runs, tasks] = await Promise.all([store.listRuns(sessionId), store.listTasks(sessionId)]);
    const receipts = runs
      .flatMap((run) => run.receipts)
      .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
    return NextResponse.json({ live: isConfigured(), receipts, tasks, ...openWork(runs, new Date()) });
  });
}

export async function DELETE(request: Request) {
  return respond(async () => {
    await getStore().deleteSession(await sessionFor(request));
    return NextResponse.json({ ok: true });
  });
}
