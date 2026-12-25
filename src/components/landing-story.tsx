"use client";

import dynamic from "next/dynamic";
import { Butterfly } from "./butterfly";
import { StagePlace } from "./stage/stage";

/** The dates in the examples depend on the visitor's clock, so they are never rendered on the server. */
const Examples = dynamic(() => import("./examples").then((module) => module.Examples), {
  ssr: false,
  loading: () => <div className="h-[40rem]" />,
});

/** Made-up hashes, only to show how different the wings can be. */
const EXAMPLES = [
  "02020207c8009060a080a00340c0123480a0",
  "0101021a40025a80607a900270901c4460b0",
  "05000230a0014070b0608002608044aa9030",
  "030201105000804050909001a0705b1270f0",
] as const;

/** Three scenes. The same particles are the mess, the prepared move and the finished thing. */
export function LandingStory({ onStart }: { onStart: () => void }) {
  return (
    <div className="overflow-x-clip">
      <section className="mx-auto grid min-h-[92svh] max-w-6xl items-center gap-6 px-5 lg:grid-cols-2">
        <div className="lg:order-2">
          <StagePlace form={0} className="h-[42svh] w-full lg:h-[70svh]" />
        </div>
        <div className="pb-16 lg:pb-0">
          <h2 className="text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
            You know what to do. It just all shouts at once.
          </h2>
          <p className="mt-6 max-w-md text-lg text-mist">
            Putting things off is rarely laziness. Researchers describe it as{" "}
            <a
              className="underline decoration-mist/50 underline-offset-4 hover:text-ink"
              href="https://eprints.whiterose.ac.uk/id/eprint/91793/1/Compass%20Paper%20revision%20FINAL.pdf"
              target="_blank"
              rel="noreferrer"
            >
              escaping a bad feeling for a moment
            </a>
            , and it is chronic for{" "}
            <a
              className="underline decoration-mist/50 underline-offset-4 hover:text-ink"
              href="https://doi.org/10.1037/0033-2909.133.1.65"
              target="_blank"
              rel="noreferrer"
            >
              some 15 to 20% of adults
            </a>
            . Another list of tips only adds to the pile.
          </p>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-16 lg:grid-cols-[5fr_6fr] lg:gap-14">
        <div>
          <StagePlace form={0.47} className="h-[36svh] w-full lg:h-[46svh]" />
          <h2 className="mt-6 text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
            One move comes forward, <span className="text-pollen">already prepared.</span>
          </h2>
          <p className="mt-5 max-w-md text-lg text-mist">
            Not advice about it. The thing itself. Say “yes, do it”, “not this one” or “make it 6 pm”. Any doubt, and
            nothing happens.
          </p>
        </div>
        <Examples />
      </section>

      <section className="mx-auto flex min-h-[100svh] max-w-4xl flex-col items-center justify-center px-5 pb-24 text-center">
        <StagePlace form={1} hash={EXAMPLES[2]} className="h-[40svh] w-full sm:h-[50svh]" />
        <h2 className="text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
          Then it is <span className="text-morpho">really done.</span>
        </h2>
        <p className="mt-5 max-w-xl text-lg text-mist">
          PAPILLON reads the result back and compares it with what you approved. Only then do you get a receipt, and a
          butterfly drawn from the fingerprint of that result.
        </p>
        <div aria-hidden="true" className="mt-10 grid w-full max-w-2xl grid-cols-4 gap-4">
          {EXAMPLES.map((hash) => (
            <Butterfly key={hash} hash={hash} alive className="w-full" />
          ))}
        </div>
        <button type="button" className="button-approve mt-10 min-h-14 px-10 text-lg" onClick={onStart}>
          Make your first move
        </button>
        <p className="mt-14 max-w-2xl text-sm text-mist">
          PAPILLON never sends a message or touches your accounts. Voice, planning and photo reading run on Sarvam AI.
          Sarvam keeps an uploaded photo or PDF for up to 8 days, and PAPILLON does not store it. Results are tied to
          this browser, and you can erase them from the Finished page.
        </p>
      </section>
    </div>
  );
}
