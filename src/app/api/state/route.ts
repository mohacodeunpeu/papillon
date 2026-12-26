import { NextResponse } from "next/server";
import { restingUntil } from "@/lib/sarvam/budget";
import { isConfigured } from "@/lib/sarvam/client";
import { openWork } from "@/lib/engine/engine";
import { canStore, getStore, respond, sessionFor } from "@/lib/server/http";

export async function GET(request: Request) {
  return respond(async () => {
    // Live mode needs a key and somewhere to keep receipts. The guided demo needs neither.
    if (!canStore()) return NextResponse.json({ live: false, liveAgainAt: null, receipts: [], tasks: [], held: [], due: [], soon: [] });
    const sessionId = await sessionFor(request);
    const store = getStore();
    const [runs, tasks, resting] = await Promise.all([
      store.listRuns(sessionId),
      store.listTasks(sessionId),
      restingUntil(store, sessionId),
    ]);
    const configured = isConfigured();
    const receipts = runs
      .flatMap((run) => run.receipts)
      .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
    return NextResponse.json({
      live: configured && !resting,
      liveAgainAt: configured ? resting : null,
      receipts,
      tasks,
      ...openWork(runs, new Date()),
    });
  });
}

export async function DELETE(request: Request) {
  return respond(async () => {
    if (canStore()) await getStore().deleteSession(await sessionFor(request));
    return NextResponse.json({ ok: true });
  });
}
