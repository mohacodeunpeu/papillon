import { StagePlace } from "./stage/stage";

const TOOLS = [
  ["Reserves the time", "A calendar block with an agenda, ready to add."],
  ["Writes the reply", "The full text, in your voice. You send it."],
  ["Writes the document", "A preparation sheet, an outline, a letter."],
  ["Stays with you", "A focus sprint for the work only you can do."],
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
          <p className="mt-5 max-w-md text-lg text-mist">
            An interview, three emails, a project. Another list of tips would only add to the pile.
          </p>
        </div>
      </section>

      <section className="mx-auto grid min-h-[92svh] max-w-6xl items-center gap-6 px-5 lg:grid-cols-2">
        <StagePlace form={0.47} className="h-[42svh] w-full lg:h-[70svh]" />
        <div className="pb-16 lg:pb-0">
          <h2 className="text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
            One move comes forward, <span className="text-pollen">already prepared.</span>
          </h2>
          <dl className="mt-8 grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {TOOLS.map(([name, detail]) => (
              <div key={name}>
                <dt className="font-semibold">{name}</dt>
                <dd className="text-mist">{detail}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-8 max-w-md text-lg text-mist">
            Say “yes, do it”, “not this one” or “make it 6 pm”. Any doubt, and nothing happens.
          </p>
        </div>
      </section>

      <section className="mx-auto flex min-h-[100svh] max-w-3xl flex-col items-center justify-center px-5 pb-24 text-center">
        <StagePlace form={1} hash="b8" className="h-[40svh] w-full sm:h-[50svh]" />
        <h2 className="text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
          Then it is <span className="text-morpho">really done.</span>
        </h2>
        <p className="mt-5 max-w-xl text-lg text-mist">
          PAPILLON reads the result back and compares it with what you approved. Only then do you get a receipt, and a
          butterfly drawn from that result alone.
        </p>
        <button type="button" className="button-approve mt-8 min-h-14 px-10 text-lg" onClick={onStart}>
          Make your first move
        </button>
        <p className="mt-12 max-w-xl text-sm text-mist">
          PAPILLON never sends a message or touches your accounts. Voice and planning run on Sarvam AI. Results are tied
          to this browser, and you can erase them from the Finished page.
        </p>
      </section>
    </div>
  );
}
