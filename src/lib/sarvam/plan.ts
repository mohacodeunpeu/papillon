import type { SarvamAI, SarvamAIClient } from "sarvamai";
import { z } from "zod";
import type { Action } from "../domain";
import { checkFacts, checkPlanFacts } from "../facts";
import { isWrittenIn, languageOf, type LanguageCode } from "../languages";
import {
  applyChanges,
  buildPlan,
  changesJsonSchema,
  changesSchema,
  parseAction,
  plannerPrompt,
  proposalJsonSchema,
  proposalSchema,
  revisionPrompt,
  toRawAction,
  type Proposal,
} from "../planner";
import { estimate } from "./budget";
import { SarvamFailure, toFailure } from "./errors";

/** Starter-plan ceiling for sarvam-105b. Reasoning tokens count against it. */
export const MAX_OUTPUT_TOKENS = 4096;
export const MAX_REVISION_TOKENS = 2048;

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
type Answer<T> = { value: T; problem?: undefined } | { value?: undefined; problem: string };

interface Format<T> {
  name: string;
  jsonSchema: Record<string, unknown>;
  schema: z.ZodType<T>;
  maxTokens?: number;
}

const requestFor = <T>(
  messages: SarvamAI.ChatCompletionRequestMessage[],
  reasoning: Reasoning,
  format: Format<T>,
) => ({
  model: "sarvam-105b" as const,
  messages,
  temperature: 0.3,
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

const RUNAWAY = /\s{80}$/;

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
      // Blanks are always legal JSON, so a strict schema alone never stops a model that only writes blanks.
      if (RUNAWAY.test(content)) break;
      if (piece.includes('"')) onText(content);
    }
  } catch (error) {
    // A dropped or refused stream is worth one plain request. A bad key, an empty balance,
    // a rate limit or 45 lost seconds are not.
    if (abortSignal.aborted) throw new SarvamFailure("timeout");
    const { code, internal } = toFailure(error);
    if (code !== "unavailable" && code !== "bad_request") throw error;
    console.warn(`[sarvam] ${format.name} stream failed: ${code} ${internal}`);
    return { problem: "the connection dropped" };
  } finally {
    report(format.name, usage, onCost);
  }
  return parseContent(content, finish, format);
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
  const reasoning = configuredReasoning();
  const format = { name: "papillon_plan", jsonSchema: proposalJsonSchema, schema: proposalSchema };
  const review = (proposal: Proposal) => {
    const { plan, strangers } = checkPlanFacts(proposal, input, now);
    const { downgraded } = buildPlan(proposal, now, timeZone);
    const spoken = proposal.tasks.map(({ title, reason }) => `${title} ${reason}`).join(" ");
    const wrongLanguage = isWrittenIn(language, spoken) ? [] : [`It is not written in ${languageOf(language).name}.`];
    if (strangers.length + downgraded.length + wrongLanguage.length > 0) {
      const count = `${strangers.length} unknown numbers, ${wrongLanguage.length} wrong language`;
      console.warn(`[sarvam] ${format.name}: ${count}; ${downgraded.join("; ")}`);
    }
    const unknown = strangers.length > 0 ? [`These are not in what the user gave you: ${strangers.join(", ")}.`] : [];
    return { plan, problems: [...wrongLanguage, ...unknown, ...downgraded] };
  };
  try {
    // Reasoning can use up the token budget and leave no JSON, so the one retry runs without it.
    const first = onProgress
      ? await askLive(client, messages, reasoning, format, (text) => onProgress(readProgress(text)), onCost)
      : await ask(client, messages, reasoning, format, onCost);
    const draft = first.value && review(first.value);
    if (draft?.problems.length === 0) return draft.plan;

    const problem = draft ? draft.problems.join(" ") : first.problem;
    if (first.value) messages.push({ role: "assistant", content: JSON.stringify(first.value) });
    messages.push({
      role: "user",
      content: `That answer cannot be used yet. ${problem} Write the complete plan again, with every field filled in and every number copied exactly. ${languageOf(language).writing}`,
    });
    const second = await ask(client, messages, "off", format, onCost).catch((error: unknown) => {
      // A usable draft is still worth showing when the second request fails.
      if (!draft) throw error;
      return { value: undefined };
    });
    const repaired = second.value && review(second.value);
    const best = repaired && (!draft || repaired.problems.length <= draft.problems.length) ? repaired : draft;
    if (!best) throw new SarvamFailure("bad_response", "plan failed validation twice");
    return best.plan;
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
  const current = JSON.stringify(toRawAction(action));
  const format = {
    name: "papillon_changes",
    jsonSchema: changesJsonSchema(action.tool),
    schema: changesSchema,
    maxTokens: MAX_REVISION_TOKENS,
  };
  const messages: SarvamAI.ChatCompletionRequestMessage[] = [
    { role: "system", content: revisionPrompt(now, timeZone) },
    {
      role: "user",
      content: JSON.stringify({
        action: toRawAction(action),
        user_said: words,
        ...(english && { user_said_in_english: english }),
      }),
    },
  ];
  try {
    // A small edit that the user is waiting for, so the first try runs without reasoning.
    const attempt = async (reasoning: Reasoning) => {
      const { value } = await ask(client, messages, reasoning, format, onCost);
      const changed = value && applyChanges(action, value);
      const checked = changed && checkFacts(changed, `${current} ${words} ${english ?? ""}`, now).action;
      const revised = checked && parseAction(checked, "", now, timeZone);
      if (!revised) return { problem: "revision failed validation" };
      if (JSON.stringify(toRawAction(revised)) !== current) return { revised };
      return { problem: "nothing changed", same: value.changes.map(({ field, value }) => `${field} is already "${value}"`) };
    };
    const first = await attempt("off");
    if (first.revised) return first.revised;
    // Seen in real runs in Hindi, Bengali, Marathi and Telugu: "make it shorter" came back word for word.
    messages.push({
      role: "user",
      content: `That did not work: ${[first.problem, ...(first.same ?? [])].join(". ")}. The user said "${english ?? words}". Answer with a value that is clearly different from the current one.`,
    });
    const { revised, problem } = await attempt("low");
    if (!revised) throw new SarvamFailure("bad_revision", problem);
    return revised;
  } catch (error) {
    throw toFailure(error);
  }
}
