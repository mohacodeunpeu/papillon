/**
 * Sends 20 synthetic requests through Sarvam 105B and the real engine, then writes BENCHMARKS.md.
 * Execution uses an in-memory database. Needs SARVAM_API_KEY.
 */
import { writeFileSync } from "node:fs";
import { findBlanks, type Action } from "@/lib/domain";
import { createClient } from "@/lib/sarvam/client";
import { SarvamFailure } from "@/lib/sarvam/errors";
import { propose } from "@/lib/sarvam/plan";
import { approve, startRun } from "@/lib/engine/engine";
import { SqliteStore } from "@/lib/server/sqlite-store";

const ZONE = "Europe/Paris";
const CONCURRENCY = 3;

const REQUESTS = [
  "I'm overwhelmed. I have an interview next week, three important emails to answer, and a project to finish.",
  "I have a chemistry exam on Monday and I haven't opened the book.",
  "I need to tell my client the delivery will be two days late.",
  "My rent paperwork is due Friday and I keep avoiding it.",
  "I should ask my manager for a day off next month.",
  "I want to start running again but I never find the time.",
  "I have to write my thesis introduction and I'm stuck.",
  "A recruiter wrote to me last week and I never answered.",
  "I need to call the dentist, buy a gift for my sister and finish my tax return.",
  "I have a pitch in three days and no slides.",
  "I owe Sam an apology for missing our meeting yesterday.",
  "My inbox has two hundred unread messages and I don't know where to begin.",
  "I need to send an invoice to a customer who still hasn't paid.",
  "I'm preparing a move at the end of January and nothing is booked.",
  "I have to review a colleague's document by tomorrow noon.",
  "I want to learn Hindi but I keep putting it off.",
  "I need to cancel my gym membership before it renews.",
  "I have two job applications to send tonight and I feel paralysed.",
  "Everything is too much today.",
  "Block an hour tomorrow at 3 pm so I can finish the budget.",
];

interface Result {
  request: string;
  planMs: number;
  tool: string;
  move: string;
  blanks: number;
  outcome: string;
  verified: boolean;
  /** A sprint needs a person, so the benchmark only starts it. */
  started: boolean;
}

/** Stands in for the user, who has to fill blanks before approving. */
function fillBlanks(action: Action): Action {
  let text = JSON.stringify(action);
  for (const blank of findBlanks(action)) text = text.replaceAll(blank, "test value");
  return JSON.parse(text) as Action;
}

async function measure(request: string): Promise<Result> {
  const store = new SqliteStore(":memory:");
  const base = { store, sessionId: "benchmark" };
  const start = performance.now();
  try {
    const run = await startRun({
      ...base,
      mode: "live",
      reading: "Reading it with Sarvam 105B",
      intention: request,
      timeZone: ZONE,
      propose: (now) => propose(createClient(), request, now, ZONE, "en-IN"),
    });
    const planMs = Math.round(performance.now() - start);
    const task = run.tasks.find((candidate) => candidate.id === run.currentTaskId)!;
    const done = await approve({ ...base, runId: run.id, taskId: task.id, action: fillBlanks(task.action) });
    return {
      request,
      planMs,
      tool: task.action.tool,
      move: task.title,
      blanks: findBlanks(task.action).length,
      outcome: done.state,
      verified: done.state === "REPORT",
      started: done.focus != null,
    };
  } catch (error) {
    const outcome = error instanceof SarvamFailure ? error.code : error instanceof Error ? error.message : "unknown";
    return { request, planMs: Math.round(performance.now() - start), tool: "-", move: "-", blanks: 0, outcome, verified: false, started: false };
  }
}

async function main() {
  createClient(); // Fails early without a key.
  const results: Result[] = [];
  const queue = REQUESTS.map((request, index) => ({ request, index }));
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        results[item.index] = await measure(item.request);
        console.log(`${item.index + 1}. ${results[item.index]!.outcome} ${results[item.index]!.planMs} ms`);
      }
    }),
  );

  const latencies = results.map((result) => result.planMs).sort((a, b) => a - b);
  const percentile = (share: number) => latencies[Math.ceil(share * latencies.length) - 1];
  const verified = results.filter((result) => result.verified).length;
  const cell = (value: string) => value.replaceAll("|", "\\|").replaceAll("\n", " ");
  writeFileSync(
    "BENCHMARKS.md",
    `# Benchmarks

Measured on ${new Date().toISOString()} by \`npm run benchmark\`, with ${CONCURRENCY} requests in parallel.
This file is generated. Do not edit the numbers by hand.

- First moves executed and verified: ${verified} of ${results.length}
- First moves that were focus sprints, started but not finished: ${results.filter((result) => result.started).length}
- Time to a proposal, median: ${percentile(0.5)} ms
- Time to a proposal, 95th percentile: ${percentile(0.95)} ms

The requests are synthetic. Blanks were filled with "test value" in place of a user. The figures cover
Sarvam 105B and the engine. They do not cover speech, and they do not judge whether the move was a good choice.

| # | Request | First move | Tool | Blanks | Proposal | Outcome |
| --- | --- | --- | --- | --- | --- | --- |
${results
  .map(
    (result, index) =>
      `| ${index + 1} | ${cell(result.request)} | ${cell(result.move)} | ${result.tool} | ${result.blanks} | ${result.planMs} ms | ${cell(result.outcome)} |`,
  )
  .join("\n")}
`,
  );
  console.log(`${verified} of ${results.length} verified. BENCHMARKS.md written.`);
}

void main();
