import { NextResponse } from "next/server";
import { EngineError } from "@/lib/engine/engine";
import { getStore, respond, sessionFor } from "@/lib/server/http";

/** Calendar blocks download as .ics. Everything else is returned as JSON. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const artifact = await getStore().getArtifact(await sessionFor(request), (await params).id);
    if (!artifact) throw new EngineError("That file was not found.", 404);
    if (artifact.tool === "create_event") {
      return new Response(artifact.content, {
        headers: {
          "Content-Type": "text/calendar; charset=utf-8",
          "Content-Disposition": 'attachment; filename="papillon.ics"',
          "Cache-Control": "private, no-store",
        },
      });
    }
    return NextResponse.json({ id: artifact.id, tool: artifact.tool, content: artifact.content });
  });
}
