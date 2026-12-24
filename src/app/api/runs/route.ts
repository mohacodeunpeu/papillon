import { z } from "zod";
import { DEMO_INTENTION, demoProposal } from "@/lib/demo";
import type { Run } from "@/lib/domain";
import { plannerPrompt } from "@/lib/planner";
import { estimate, reserve } from "@/lib/sarvam/budget";
import { createClient } from "@/lib/sarvam/client";
import { MAX_OUTPUT_TOKENS, planningInput, propose, type PlanProgress } from "@/lib/sarvam/plan";
import { MAX_TEXT } from "@/lib/sarvam/read-document";
import { EngineError, startRun } from "@/lib/server/engine";
import { describeFailure, getStore, readJson, respond, sessionFor } from "@/lib/server/http";
import { isValidTimeZone } from "@/lib/time";

export const maxDuration = 120;

const timeZone = z.string().max(64).refine(isValidTimeZone);
const bodySchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("demo"), timeZone }),
  z.object({
    mode: z.literal("live"),
    timeZone,
    intention: z.string().trim().min(3).max(2000),
    document: z.object({ name: z.string().trim().min(1).max(120), text: z.string().min(1).max(MAX_TEXT) }).optional(),
  }),
]);

/** One JSON object per line: progress while the plan is being written, then the run or an error. */
export type PlanLine =
  | ({ type: "progress" } & PlanProgress)
  | { type: "run"; run: Run }
  | { type: "error"; error: string };

function streamPlan(work: (onProgress: (progress: PlanProgress) => void) => Promise<Run>): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (line: PlanLine) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
        } catch {
          // The visitor left. The plan is still saved, and the home page offers it again.
        }
      };
      let sent = "";
      try {
        const run = await work((progress) => {
          const latest = JSON.stringify(progress);
          if (latest === sent) return;
          sent = latest;
          send({ type: "progress", ...progress });
        });
        send({ type: "run", run });
      } catch (error) {
        send({ type: "error", error: describeFailure(error).body.error });
      }
      try {
        controller.close();
      } catch {
        // Already closed by the visitor.
      }
    },
  });
  return new Response(body, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform" },
  });
}

export async function POST(request: Request) {
  return respond(async () => {
    const sessionId = await sessionFor(request);
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) throw new EngineError("Say or type a little more, up to 2,000 characters.", 400);
    const body = parsed.data;
    const store = getStore();

    if (body.mode === "demo") {
      return streamPlan((onProgress) =>
        startRun({
          store,
          sessionId,
          mode: "demo",
          intention: DEMO_INTENTION,
          timeZone: body.timeZone,
          reading: "Using the demo script",
          propose: async (now) => {
            const proposal = demoProposal(now, body.timeZone);
            onProgress({ summary: proposal.summary, titles: proposal.tasks.map((task) => task.title) });
            return proposal;
          },
        }),
      );
    }

    const client = createClient();
    const input = planningInput(body.intention, body.document?.text);
    // Characters over-count English tokens. Doubled because a bad plan is retried once.
    const inputTokens = plannerPrompt(new Date(), body.timeZone).length + input.length;
    await reserve(store, sessionId, "chat", 2 * estimate.chat(inputTokens, MAX_OUTPUT_TOKENS));
    return streamPlan((onProgress) =>
      startRun({
        store,
        sessionId,
        mode: "live",
        intention: body.intention,
        source: body.document?.name,
        timeZone: body.timeZone,
        reading: "Reading it with Sarvam 105B",
        propose: (now) => propose(client, input, now, body.timeZone, onProgress),
      }),
    );
  });
}
