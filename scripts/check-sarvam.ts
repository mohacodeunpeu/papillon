/**
 * Calls each Sarvam API once, on its own, and prints what came back.
 * Costs well under one rupee. Needs SARVAM_API_KEY.
 */
import { DEMO_INTENTION } from "@/lib/demo";
import { buildPlan } from "@/lib/planner";
import { createClient } from "@/lib/sarvam/client";
import { SarvamFailure } from "@/lib/sarvam/errors";
import { decide } from "@/lib/sarvam/decide";
import { propose, revise } from "@/lib/sarvam/plan";
import { speak } from "@/lib/sarvam/speak";
import { transcribe } from "@/lib/sarvam/transcribe";

const ZONE = "Europe/Paris";
let failed = false;

async function step<T>(name: string, work: () => Promise<T>, show: (value: T) => string): Promise<T | null> {
  const start = performance.now();
  try {
    const value = await work();
    console.log(`PASS ${name} (${Math.round(performance.now() - start)} ms): ${show(value)}`);
    return value;
  } catch (error) {
    failed = true;
    const detail = error instanceof SarvamFailure ? `${error.code} ${error.internal}` : String(error);
    console.log(`FAIL ${name} (${Math.round(performance.now() - start)} ms): ${detail}`);
    return null;
  }
}

async function main() {
  const client = createClient();
  const audio = await step(
    "Bulbul v4 Flash",
    () => speak(client, DEMO_INTENTION),
    (bytes) => `${bytes.length} bytes of MP3`,
  );
  if (audio) {
    // Synthetic speech, so this checks the API contract and not accuracy on real voices.
    const file = new File([new Uint8Array(audio)], "speech.mp3", { type: "audio/mpeg" });
    await step("Saaras v4", () => transcribe(client, file), (text) => text);
  } else {
    failed = true;
    console.log("SKIP Saaras v4: no audio to transcribe");
  }
  const now = new Date();
  const proposal = await step(
    "Sarvam 105B",
    () => propose(client, DEMO_INTENTION, now, ZONE),
    (proposal) => {
      const plan = buildPlan(proposal, now, ZONE);
      return `${plan.tasks.length} tasks, ${plan.downgraded} downgraded\n${JSON.stringify(plan.tasks, null, 2)}`;
    },
  );
  const action = proposal && buildPlan(proposal, now, ZONE).tasks[0]?.action;
  if (action) {
    for (const words of ["Yes, do it", "No, not this one", "Make the title shorter", "What is the weather?"]) {
      await step(`Sarvam Prism "${words}"`, () => decide(client, words, action), JSON.stringify);
    }
    await step(
      "Sarvam 105B spoken change",
      () => revise(client, action, "Make the title shorter", now, ZONE),
      (changed) => JSON.stringify(changed),
    );
  }
  process.exitCode = failed ? 1 : 0;
}

void main();
