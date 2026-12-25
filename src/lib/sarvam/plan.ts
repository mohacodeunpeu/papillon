import type { SarvamAI, SarvamAIClient } from "sarvamai";
import { z } from "zod";
import type { Action } from "../domain";
import type { LanguageCode } from "../languages";
import {
  ACTION_JSON_SCHEMAS,
  parseAction,
  plannerPrompt,
  proposalJsonSchema,
  proposalSchema,
  rawActionSchema,
  revisionPrompt,
  toRawAction,
  type Proposal,
} from "../planner";
import { SarvamFailure, toFailure } from "./errors";

/** Starter-plan ceiling for sarvam-105b. Reasoning tokens count against it. */
export const MAX_OUTPUT_TOKENS = 4096;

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
}

const requestFor = <T>(
  messages: SarvamAI.ChatCompletionRequestMessage[],
  reasoning: Reasoning,
  format: Format<T>,
) => ({
  model: "sarvam-105b" as const,
  messages,
  temperature: 0.3,
  max_tokens: MAX_OUTPUT_TOKENS,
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
): Promise<Answer<T>> {
  const response = await client.chat.completionsV2(
    { ...requestFor(messages, reasoning, format), stream: false },
    { timeoutInSeconds: 45, maxRetries: 1 },
  );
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
): Promise<Answer<T>> {
  // The SDK's streaming call has no timeout or retry of its own.
  const abortSignal = AbortSignal.timeout(45_000);
  let content = "";
  let finish: string | null | undefined;
  try {
    const chunks = await client.chat.completionsV2(
      { ...requestFor(messages, reasoning, format), stream: true },
      { abortSignal },
    );
    for await (const chunk of chunks) {
      const parsed = chunkSchema.safeParse(chunk);
      const choice = parsed.success ? parsed.data.choices[0] : undefined;
      finish = choice?.finish_reason ?? finish;
      const piece = choice?.delta?.content;
      if (!piece) continue;
      content += piece;
      // Seen in real runs: the model writes blanks until it runs out of tokens, about 12 seconds later.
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
  return refuse(parsed.error.issues.slice(0, 5).map(({ path, code }) => `${path.join(".")} ${code}`).join("; "));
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

/** Sarvam 105B with a strict JSON schema. The result is a proposal, never an instruction to execute. */
export async function propose(
  client: SarvamAIClient,
  input: string,
  now: Date,
  timeZone: string,
  language: LanguageCode,
  onProgress?: (progress: PlanProgress) => void,
): Promise<Proposal> {
  const messages: SarvamAI.ChatCompletionRequestMessage[] = [
    { role: "system", content: plannerPrompt(now, timeZone, language) },
    { role: "user", content: input },
  ];
  const reasoning = configuredReasoning();
  const format = { name: "papillon_plan", jsonSchema: proposalJsonSchema, schema: proposalSchema };
  try {
    // Reasoning can use up the token budget and leave no JSON, so the one retry runs without it.
    const first = onProgress
      ? askLive(client, messages, reasoning, format, (text) => onProgress(readProgress(text)))
      : ask(client, messages, reasoning, format);
    const { value, problem } = await first;
    if (value) return value;
    const again = `Your last answer could not be used (${problem}). Write the complete plan again, with every field filled in.`;
    const second = await ask(client, [...messages, { role: "user", content: again }], "off", format);
    if (!second.value) throw new SarvamFailure("bad_response", "plan failed validation twice");
    return second.value;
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
): Promise<Action> {
  const messages: SarvamAI.ChatCompletionRequestMessage[] = [
    { role: "system", content: revisionPrompt(now, timeZone) },
    { role: "user", content: JSON.stringify({ action: toRawAction(action), user_said: words }) },
  ];
  try {
    // A small edit that the user is waiting for, so reasoning stays off.
    const { value: raw } = await ask(client, messages, "off", {
      name: "papillon_action",
      jsonSchema: ACTION_JSON_SCHEMAS[action.tool],
      schema: rawActionSchema,
    });
    const revised = raw && raw.tool === action.tool ? parseAction(raw, "", now, timeZone) : null;
    if (!revised) throw new SarvamFailure("bad_revision", "revision failed validation");
    return revised;
  } catch (error) {
    throw toFailure(error);
  }
}
