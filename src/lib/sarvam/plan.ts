import type { SarvamAI, SarvamAIClient } from "sarvamai";
import { z } from "zod";
import type { Action } from "../domain";
import { checkFacts, checkPlanFacts, copiedQuestion, dropNews, greetsItsSender, lostReference, passesOnNews } from "../facts";
import { asksForLess, isWrittenIn, languageOf, type LanguageCode } from "../languages";
import {
  applyChanges,
  buildPlan,
  changesJsonSchema,
  changesSchema,
  forgottenWorries,
  parseAction,
  plannerPrompt,
  proposalJsonSchema,
  proposalSchema,
  revisionPrompt,
  toRawAction,
  versionsJsonSchema,
  versionsSchema,
  type Changes,
  type Proposal,
  type RawAction,
} from "../planner";
import { estimate } from "./budget";
import { SarvamFailure, toFailure } from "./errors";
import { withNativeSubjects } from "./translate";

/** Starter-plan ceiling for sarvam-105b. Reasoning tokens count against it. */
export const MAX_OUTPUT_TOKENS = 4096;
export const MAX_REVISION_TOKENS = 2048;
/** Two tries, and one plain request for each stream that breaks. */
export const MAX_REVISION_REQUESTS = 4;

const usageSchema = z.object({ prompt_tokens: z.number(), completion_tokens: z.number() });

/** Hears once per request what it cost, or null when the request failed or did not say. */
export type OnCost = (inr: number | null) => void;

function report(name: string, usage: unknown, onCost?: OnCost) {
  const parsed = usageSchema.safeParse(usage);
  if (!parsed.success) return onCost?.(null);
  const { prompt_tokens, completion_tokens } = parsed.data;
  console.info(`[sarvam] ${name}: ${prompt_tokens} tokens in, ${completion_tokens} out`);
  onCost?.(estimate.chat(prompt_tokens, completion_tokens));
}

const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: z.object({ content: z.string().nullish() }),
      }),
    )
    .min(1),
});

type Reasoning = "low" | "medium" | "high" | "off";

function configuredReasoning(): Reasoning {
  const value = process.env.SARVAM_REASONING;
  return value === "medium" || value === "high" || value === "off" ? value : "low";
}

/** What the model wrote, or why it cannot be used. The problem names fields, never their content. */
type Answer<T> = { value: T; problem?: undefined; dropped?: undefined } | { value?: undefined; problem: string; dropped?: true };

interface Format<T> {
  name: string;
  jsonSchema: Record<string, unknown>;
  schema: z.ZodType<T>;
  maxTokens?: number;
  temperature?: number;
}

const requestFor = <T>(
  messages: SarvamAI.ChatCompletionRequestMessage[],
  reasoning: Reasoning,
  format: Format<T>,
) => ({
  model: "sarvam-105b" as const,
  messages,
  temperature: format.temperature ?? 0.3,
  max_tokens: format.maxTokens ?? MAX_OUTPUT_TOKENS,
  // The docs turn reasoning off on sarvam-105b with an explicit null, which the SDK type omits.
  // requestOptions.additionalBodyParameters is not an option: sarvamai 1.1.25 ignores it here.
  reasoning_effort: (reasoning === "off" ? null : reasoning) as SarvamAI.ReasoningEffort,
  response_format: {
    type: "json_schema" as const,
    json_schema: { name: format.name, strict: true, schema: format.jsonSchema },
  },
});

async function ask<T>(
  client: SarvamAIClient,
  messages: SarvamAI.ChatCompletionRequestMessage[],
  reasoning: Reasoning,
  format: Format<T>,
  onCost?: OnCost,
): Promise<Answer<T>> {
  let usage: unknown;
  let response: unknown;
  try {
    const completion = await client.chat.completionsV2(
      { ...requestFor(messages, reasoning, format), stream: false },
      { timeoutInSeconds: 45, maxRetries: 1 },
    );
    response = completion;
    usage = completion.usage;
  } finally {
    report(format.name, usage, onCost);
  }
  const envelope = responseSchema.safeParse(response);
  const choice = envelope.success ? envelope.data.choices[0] : undefined;
  return parseContent(choice?.message.content, choice?.finish_reason, format);
}

const chunkSchema = z.object({
  choices: z.array(
    z.object({
      finish_reason: z.string().nullish(),
      delta: z.object({ content: z.string().nullish() }).nullish(),
    }),
  ),
});

/** True when the text ends in blanks only, or in the same few characters over and over. */
export function runsAway(text: string): boolean {
  if (/\s{80}$/.test(text)) return true;
  for (let period = 1; period <= 60; period++) {
    const tail = text.slice(-Math.max(80, 4 * period));
    if (tail.length >= 80 && tail.slice(period) === tail.slice(0, -period)) return true;
  }
  return false;
}

/** Same request, read token by token. `onText` receives everything written so far. */
async function askLive<T>(
  client: SarvamAIClient,
  messages: SarvamAI.ChatCompletionRequestMessage[],
  reasoning: Reasoning,
  format: Format<T>,
  onText: (text: string) => void,
  onCost?: OnCost,
): Promise<Answer<T>> {
  // The SDK's streaming call has no timeout or retry of its own.
  const abortSignal = AbortSignal.timeout(45_000);
  let content = "";
  let finish: string | null | undefined;
  let usage: unknown;
  let runaway = false;
  try {
    const chunks = await client.chat.completionsV2(
      { ...requestFor(messages, reasoning, format), stream: true, stream_options: { include_usage: true } },
      { abortSignal },
    );
    for await (const chunk of chunks) {
      usage = chunk.usage ?? usage;
      const parsed = chunkSchema.safeParse(chunk);
      const choice = parsed.success ? parsed.data.choices[0] : undefined;
      finish = choice?.finish_reason ?? finish;
      const piece = choice?.delta?.content;
      if (!piece) continue;
      content += piece;
      // Both are legal inside JSON, so a strict schema alone never stops them. In real runs they went on
      // until the token budget was gone, which took seven seconds.
      runaway = runsAway(content);
      if (runaway) break;
      if (piece.includes('"')) onText(content);
    }
  } catch (error) {
    // A dropped or refused stream is worth one plain request. A bad key, an empty balance,
    // a rate limit or 45 lost seconds are not.
    if (abortSignal.aborted) throw new SarvamFailure("timeout");
    const { code, internal } = toFailure(error);
    if (code !== "unavailable" && code !== "bad_request") throw error;
    console.warn(`[sarvam] ${format.name} stream failed: ${code} ${internal}`);
    return { problem: "the connection dropped", dropped: true };
  } finally {
    report(format.name, usage, onCost);
  }
  const answer = parseContent(content, finish, format);
  const cut = answer.problem !== undefined && !finish && !runaway;
  return cut ? { ...answer, dropped: true } : answer;
}

function parseContent<T>(
  content: string | null | undefined,
  finish: string | null | undefined,
  format: Format<T>,
): Answer<T> {
  const refuse = (problem: string) => {
    const blanks = content?.match(/\s/g)?.length ?? 0;
    console.warn(
      `[sarvam] ${format.name} refused: ${problem}, finish=${finish ?? "none"}, characters=${content?.length ?? 0}, blanks=${blanks}`,
    );
    return { problem };
  };
  // Tolerates a code fence or a sentence around the object. The schema still decides.
  const json = content?.slice(content.indexOf("{"), content.lastIndexOf("}") + 1);
  if (!json) return refuse("no JSON");
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return refuse("broken JSON");
  }
  const parsed = format.schema.safeParse(value);
  if (parsed.success) return { value: parsed.data };
  return refuse(parsed.error.issues.slice(0, 5).map(({ path, message }) => `${path.join(".")}: ${message}`).join("; "));
}

export interface PlanProgress {
  summary: string;
  /** Task titles in the order the model writes them, before ranking. */
  titles: string[];
}

/** Reads the summary and the task titles out of JSON that is still being written. */
export function readProgress(partial: string): PlanProgress {
  const progress: PlanProgress = { summary: "", titles: [] };
  let depth = 0;
  let key = "";
  for (const [token, text, colon] of partial.matchAll(/"((?:[^"\\]|\\.)*)"\s*(:)?|[{}[\]]/g)) {
    if (text === undefined) {
      depth += token === "{" || token === "[" ? 1 : -1;
      key = "";
    } else if (colon) {
      key = text;
    } else {
      const value = text.replace(/\\n/g, " ").replace(/\\(.)/g, "$1");
      if (key === "summary" && depth === 1) progress.summary = value;
      if (key === "title" && depth === 3) progress.titles.push(value);
      key = "";
    }
  }
  return progress;
}

/** What a photo or PDF said goes in as data next to the user's own words. */
export const planningInput = (intention: string, document?: string) =>
  document ? `${intention}\n\n<document>\n${document}\n</document>` : intention;

/** How often a plan is asked for. The third time only when there is nothing usable to show yet. */
export const PLAN_TRIES = 3;

/**
 * Sarvam 105B with a strict JSON schema. The result is a proposal, never an instruction to execute.
 * An answer with a problem that code can see gets one more try, with the problem named.
 */
export async function propose(
  client: SarvamAIClient,
  input: string,
  now: Date,
  timeZone: string,
  language: LanguageCode,
  onProgress?: (progress: PlanProgress) => void,
  onCost?: OnCost,
): Promise<Proposal> {
  const messages: SarvamAI.ChatCompletionRequestMessage[] = [
    { role: "system", content: plannerPrompt(now, timeZone, language) },
    { role: "user", content: input },
  ];
  const format = { name: "papillon_plan", jsonSchema: proposalJsonSchema, schema: proposalSchema };
  // What the user said themselves may well come back as a question in their letter.
  const [ownWords = "", document = ""] = input.split("<document>");
  const review = (proposal: Proposal) => {
    const { plan: checked, strangers } = checkPlanFacts(proposal, input, now);
    const plan = { ...checked, tasks: checked.tasks.map((task) => ({ ...task, action: dropNews(task.action, document, ownWords) })) };
    const { tasks, downgraded } = buildPlan(proposal, now, timeZone);
    console.info(`[sarvam] ${format.name}: ${proposal.worries?.length} worries, ${proposal.tasks.length} tasks, ${tasks.length} kept`);
    const spoken = tasks.map(({ title, reason }) => `${title} ${reason}`).join(" ");
    const wrongLanguage = isWrittenIn(language, spoken) ? [] : [`It is not written in ${languageOf(language).name}.`];
    const confused = proposal.tasks.flatMap(({ action }) => greetsItsSender(action) ?? []);
    if (strangers.length + downgraded.length + confused.length + wrongLanguage.length > 0) {
      const count = `${strangers.length} unknown facts, ${confused.length} wrong greetings, ${wrongLanguage.length} wrong language`;
      console.warn(`[sarvam] ${format.name}: ${count}; ${downgraded.join("; ")}`);
    }
    const unknown = strangers.length > 0 ? [`These are not in what the user gave you: ${strangers.join(", ")}.`] : [];
    const greetings = confused.map((name) => `The letter from ${name} also greets ${name}. Greet the person or company it goes to.`);
    const copied = proposal.tasks
      .flatMap(({ action }) => copiedQuestion(action, document) ?? [])
      .map((question) => `The letter repeats what the document asks the user: "${question}". Give the user's own answer instead.`);
    const news = plan.tasks.some(({ action }) => passesOnNews(action, document, ownWords))
      ? ["The letter says that something was not received or has not arrived. Only the sender of the document can say that. Write that the user has not paid yet, or leave it out."]
      : [];
    // Bulbul reads these lines aloud, and nobody can follow a spoken address.
    const unspeakable = tasks.some(({ title, reason }) => `${title} ${reason}`.includes("@"))
      ? ["A title or a reason holds an email address. Use the name instead."]
      : [];
    return { plan, problems: [...wrongLanguage, ...forgottenWorries(proposal), ...unknown, ...greetings, ...copied, ...news, ...unspeakable, ...downgraded] };
  };
  try {
    let best: ReturnType<typeof review> | undefined;
    // Streaming shows the plan as it is written, and notices at once when the model only writes blanks.
    let stream = onProgress !== undefined;
    for (let tries = 1; tries <= PLAN_TRIES; tries++) {
      // Reasoning can use up the token budget and leave no JSON, so only the first try has it.
      const reasoning = tries === 1 ? configuredReasoning() : "off";
      const show = (text: string) => tries === 1 && onProgress?.(readProgress(text));
      const request = stream
        ? askLive(client, messages, reasoning, format, show, onCost)
        : ask(client, messages, reasoning, format, onCost);
      const answer: Answer<Proposal> = await request.catch((error: unknown) => {
        // A usable draft is still worth showing when a later request fails.
        if (!best) throw error;
        return { problem: "the request failed" };
      });
      const reviewed = answer.value && review(answer.value);
      if (reviewed && (!best || reviewed.problems.length <= best.problems.length)) best = reviewed;
      if (best && (tries > 1 || best.problems.length === 0)) break;

      if (answer.dropped) stream = false;
      if (answer.value) messages.push({ role: "assistant", content: JSON.stringify(answer.value) });
      messages.push({
        role: "user",
        content: `That answer cannot be used yet. ${best?.problems.join(" ") ?? answer.problem} Write the complete plan again, with every field filled in and every number copied exactly. ${languageOf(language).writing}`,
      });
    }
    if (!best) throw new SarvamFailure("bad_response", `plan failed validation ${PLAN_TRIES} times`);
    return await withNativeSubjects(client, best.plan, language, now, onCost);
  } catch (error) {
    throw toFailure(error);
  }
}

/**
 * Applies a spoken change such as "make it 6 pm" to the prepared action.
 * The result goes back to the approval screen. It is never executed from here.
 */
export async function revise(
  client: SarvamAIClient,
  action: Action,
  words: string,
  now: Date,
  timeZone: string,
  english?: string,
  onCost?: OnCost,
): Promise<Action> {
  const before = toRawAction(action);
  const messages: SarvamAI.ChatCompletionRequestMessage[] = [
    { role: "system", content: revisionPrompt(now, timeZone) },
    { role: "user", content: JSON.stringify({ action: before, user_said: words, ...(english && { user_said_in_english: english }) }) },
  ];
  const shorter = asksForLess(words, english);
  const dropsFacts = DROPS_FACTS.test(english ?? words);
  let problem = "revision failed validation";
  /** Used when the second try is no better: only a little shorter, or with a number that became a blank. */
  let slight: Action | undefined;
  let mended: Action | undefined;
  let blanked: Action | undefined;
  const apply = (changes: Changes, mend = true): Action | null => {
    const changed = applyChanges(action, changes);
    if (!changed) return null;
    const checked = checkFacts(changed, `${JSON.stringify(before)} ${words} ${english ?? ""}`, now);
    const revised = parseAction(checked.action, "", now, timeZone);
    if (!revised) return null;
    const after = toRawAction(revised);
    if (JSON.stringify(after) === JSON.stringify(before)) problem = "nothing changed";
    else if (losesText(before, after)) problem = "a text came back empty";
    else if (shorter && !isShorter(before, after)) problem = "it is not shorter";
    else if (checked.strangers.length > 0) {
      problem = `${checked.strangers.join(", ")} is not in the action. Copy every number exactly`;
      blanked ??= revised;
    } else if (shorter && losesScript(before, after)) problem = "it is in another language. Keep the language of the current value";
    else if (shorter && !dropsFacts && lostReference(before, after)) {
      const lost = lostReference(before, after);
      // The model often writes a good short line without the number, so code puts the number back.
      const [change] = changes.changes;
      if (mend && change && changes.changes.length === 1 && (change.field === "subject" || change.field === "title")) {
        const whole = apply({ changes: [{ ...change, value: `${change.value.trim().replace(/[.,:;\s-]+$/, "")}, ${lost}` }] }, false);
        if (whole) return whole;
      }
      problem = `${lost} is no longer in the action. Keep it in the new value`;
    } else if (shorter && !isShorter(before, after, 0.8)) {
      problem = "it is hardly shorter";
      slight ??= revised;
    } else return revised;
    return null;
  };
  /** Streams, because a run of blanks is then cut at once instead of filling the whole token budget. */
  const request = async <T>(reasoning: Reasoning, format: Format<T>) => {
    const answer = await askLive(client, messages, reasoning, format, () => {}, onCost);
    return answer.dropped ? ask(client, messages, reasoning, format, onCost) : answer;
  };
  try {
    // A small edit that the user is waiting for, so the first try runs without reasoning.
    const changes = await request("off", {
      name: "papillon_changes",
      jsonSchema: changesJsonSchema(action.tool),
      schema: changesSchema,
      maxTokens: MAX_REVISION_TOKENS,
    });
    const first = changes.value && apply(changes.value);
    if (first) return first;
    // Seen in real runs in five languages: "make it shorter" came back word for word.
    messages.push({ role: "user", content: retryNote(before, changes.value, english ?? words, problem, shorter) });
    const versions = await request("low", {
      name: "papillon_versions",
      jsonSchema: versionsJsonSchema(action.tool, fieldOf(before, changes.value)),
      schema: versionsSchema,
      maxTokens: MAX_REVISION_TOKENS,
      temperature: 0.7,
    });
    for (const value of versions.value?.versions ?? []) {
      const revised = apply({ changes: [{ field: versions.value!.field, value }] });
      if (revised) return revised;
    }
    const spare = slight ?? blanked;
    if (spare) return spare;
    throw new SarvamFailure("bad_revision", problem);
  } catch (error) {
    throw toFailure(error);
  }
}

/** The one text field that the first try was about, if it was only one. */
function fieldOf(before: RawAction, changes: Changes | undefined): keyof RawAction | undefined {
  const [first, ...others] = changes?.changes ?? [];
  return first && others.length === 0 && TEXTS.some((field) => field === first.field && before[field])
    ? (first.field as keyof RawAction)
    : undefined;
}

/** A number of words to stay under works where "shorter" alone gave the same line back. */
function retryNote(before: RawAction, changes: Changes | undefined, words: string, problem: string, shorter: boolean): string {
  const field = fieldOf(before, changes);
  const failed = `That did not work: ${problem}. The user said "${words}".`;
  if (!field) {
    const limit = shorter ? " Each one has fewer words than the current value." : "";
    return `${failed} Pick the one field this is about and write three different new versions of it.${limit}`;
  }
  const value = String(before[field]);
  const count = value.split(/\s+/).length;
  const limit = shorter ? `, each with at most ${Math.max(1, Math.floor((count * 2) / 3))} words` : "";
  const size = shorter ? ` That is ${count} words.` : "";
  return `${failed} ${field} is now "${value}".${size} Write three different new versions of it${limit}.`;
}

const TEXTS = ["title", "subject", "body", "notes"] as const;

/** The user wants a number gone, so a shorter text may lose it. */
const DROPS_FACTS = /\b(?:without|remove|delete|drop|leave out|take out)\b/i;

/** Every text that changed has to be shorter. A short subject does not make up for a longer letter. */
const isShorter = (before: RawAction, after: RawAction, share = 1) =>
  after.duration_minutes < before.duration_minutes ||
  TEXTS.every((field) => after[field] === before[field] || after[field].length < before[field].length * share);

/** A real run in Tamil shortened a subject to "2nd reminder - Account 5520-118". */
const losesScript = (before: RawAction, after: RawAction) =>
  TEXTS.some((field) => NOT_LATIN.test(before[field]) && /\p{L}/u.test(after[field]) && !NOT_LATIN.test(after[field]));
const NOT_LATIN = /[^\p{Script=Latin}\P{L}]/u;

/** A real run in Marathi shortened a subject to "...". Only notes may be removed. */
const losesText = (before: RawAction, after: RawAction) =>
  (["title", "subject", "body"] as const).some((field) => /\p{L}/u.test(before[field]) && !/\p{L}/u.test(after[field]));
