/**
 * Sends 20 synthetic requests to a deployed PAPILLON, approves each first move, then writes BENCHMARKS.md:
 *   npm run benchmark -- https://example.vercel.app
 * With a language, it plans that language's three examples three times each and only prints the result:
 *   npm run benchmark -- https://example.vercel.app hi-IN
 * Everything runs as it does for a visitor: Sarvam 105B, the engine and the database. Costs a few rupees.
 * A Vercel share link works too, for a deployment that is not public. The data is erased at the end.
 */
import { writeFileSync } from "node:fs";
import { fillBlank, findBlanks, type Run } from "@/lib/domain";
import { isWrittenIn, LANGUAGE_CODES, LANGUAGES } from "@/lib/languages";
import { post, Visitor } from "./visitor";

const ZONE = "Europe/Paris";
const CONCURRENCY = 3;

if (!process.argv[2]) throw new Error("Usage: npm run benchmark -- https://your-site");
const visitor = new Visitor(new URL(process.argv[2]));
const language = LANGUAGE_CODES.find((code) => code === (process.argv[3] ?? "en-IN"));
if (!language) throw new Error(`Languages: ${LANGUAGE_CODES.join(", ")}`);

const ENGLISH_REQUESTS = [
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

const examples = LANGUAGES[language].examples.map(([, words]) => words);
const REQUESTS = language === "en-IN" ? ENGLISH_REQUESTS : [...examples, ...examples, ...examples];

interface Result {
  request: string;
  planned: boolean;
  planMs: number;
  tool: string;
  move: string;
  /** The tasks behind the first move, for the console only. */
  waiting: string;
  blanks: number;
  outcome: string;
  verified: boolean;
  /** A sprint needs a person, so the benchmark only starts it. */
  started: boolean;
}

async function measure(request: string): Promise<Result> {
  const result: Result = { request, planned: false, planMs: 0, tool: "-", move: "-", waiting: "", blanks: 0, outcome: "", verified: false, started: false };
  const start = performance.now();
  try {
    const run = await visitor.plan({ intention: request, timeZone: ZONE, language }).finally(() => {
      result.planMs = Math.round(performance.now() - start);
    });
    const task = run.tasks.find((candidate) => candidate.id === run.currentTaskId)!;
    if (run.tasks.some(({ title, reason }) => !isWrittenIn(language!, `${title} ${reason}`))) {
      throw new Error(`not written in ${LANGUAGES[language!].name}: ${JSON.stringify(run.tasks.map(({ title, reason }) => [title, reason]))}`);
    }
    const others = run.tasks.filter(({ id }) => id !== task.id);
    const waiting = others.map(({ title, action }) => ` | ${title} (${action.tool})`).join("");
    Object.assign(result, { planned: true, tool: task.action.tool, move: task.title, waiting, blanks: findBlanks(task.action).length });
    // Stands in for the user, who fills in what only they know before approving.
    const action = findBlanks(task.action).reduce((filled, blank) => fillBlank(filled, blank, "test value"), task.action);
    const { run: done } = await visitor.json<{ run: Run }>(`/api/runs/${run.id}/approve`, post({ taskId: task.id, action }));
    const evidence = done.receipts.at(-1)?.evidence;
    result.verified = evidence != null && evidence.checks.every((check) => check.passed);
    result.started = done.focus != null;
    result.outcome = result.started ? "started" : result.verified ? "verified" : done.state;
  } catch (error) {
    result.outcome = error instanceof Error ? error.message : "unknown";
  }
  return result;
}

async function main() {
  await visitor.enter();
  const { live } = await visitor.json<{ live: boolean }>("/api/state");
  if (!live) throw new Error("The site has no Sarvam key.");
  const results: Result[] = [];
  const queue = REQUESTS.map((request, index) => ({ request, index }));
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        results[item.index] = await measure(item.request);
        const { outcome, planMs, move, tool, waiting } = results[item.index]!;
        console.log(`${item.index + 1}. ${outcome} ${planMs} ms: ${move} (${tool})${waiting}`);
      }
    }),
  );

  await visitor.call("/api/state", { method: "DELETE" });

  const planned = results.filter((result) => result.planned);
  if (language !== "en-IN") {
    console.log(`${planned.length} of ${results.length} plans written in ${LANGUAGES[language!].name}.`);
    return;
  }
  const latencies = planned.map((result) => result.planMs).sort((a, b) => a - b);
  const percentile = (share: number) => latencies[Math.ceil(share * latencies.length) - 1];
  const verified = results.filter((result) => result.verified).length;
  const cell = (value: string) => value.replaceAll("|", "\\|").replaceAll("\n", " ");
  writeFileSync(
    "BENCHMARKS.md",
    `# Benchmarks

Measured on ${new Date().toISOString()} at ${visitor.site.origin} by \`npm run benchmark\`, with ${CONCURRENCY} requests in parallel.
This file is generated. Do not edit the numbers by hand.

- Requests that became a plan: ${planned.length} of ${results.length}
- First moves executed and verified: ${verified} of ${results.length}
- First moves that were focus sprints, started but not finished: ${results.filter((result) => result.started).length}
- Time to a proposal when there was one, median: ${percentile(0.5)} ms
- Time to a proposal, 95th percentile: ${percentile(0.95)} ms

The requests are synthetic. Blanks were filled with "test value" in place of a user, and each first move was
approved without reading it. The times include the network and the database. The figures do not cover speech,
and they do not judge whether the move was a good choice.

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
