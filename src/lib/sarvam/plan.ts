import type { SarvamAI, SarvamAIClient } from "sarvamai";
import { z } from "zod";
import { plannerPrompt, proposalJsonSchema, proposalSchema, type Proposal } from "../planner";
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

async function ask(
  client: SarvamAIClient,
  messages: SarvamAI.ChatCompletionRequestMessage[],
  reasoning: Reasoning,
): Promise<Proposal | null> {
  const response = await client.chat.completionsV2(
    {
      model: "sarvam-105b",
      messages,
      temperature: 0.3,
      max_tokens: MAX_OUTPUT_TOKENS,
      stream: false,
      // The docs turn reasoning off on sarvam-105b with an explicit null, which the SDK type omits.
      // requestOptions.additionalBodyParameters is not an option: sarvamai 1.1.25 ignores it here.
      reasoning_effort: (reasoning === "off" ? null : reasoning) as SarvamAI.ReasoningEffort,
      response_format: {
        type: "json_schema",
        json_schema: { name: "papillon_plan", strict: true, schema: proposalJsonSchema },
      },
    },
    { timeoutInSeconds: 45, maxRetries: 1 },
  );
  const envelope = responseSchema.safeParse(response);
  const content = envelope.success ? envelope.data.choices[0]?.message.content : null;
  if (!content) return null;
  try {
    const parsed = proposalSchema.safeParse(JSON.parse(content));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Sarvam 105B with a strict JSON schema. The result is a proposal, never an instruction to execute. */
export async function propose(
  client: SarvamAIClient,
  intention: string,
  now: Date,
  timeZone: string,
): Promise<Proposal> {
  const messages: SarvamAI.ChatCompletionRequestMessage[] = [
    { role: "system", content: plannerPrompt(now, timeZone) },
    { role: "user", content: intention },
  ];
  try {
    // Reasoning can use up the token budget and leave no JSON, so the one retry runs without it.
    const proposal =
      (await ask(client, messages, configuredReasoning())) ?? (await ask(client, messages, "off"));
    if (!proposal) throw new SarvamFailure("bad_response", "plan failed validation twice");
    return proposal;
  } catch (error) {
    throw toFailure(error);
  }
}
