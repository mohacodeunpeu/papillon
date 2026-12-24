import type { RunEvent, RunState } from "@/lib/domain";

const STEPS: { state: RunState; label: string }[] = [
  { state: "INPUT", label: "Heard" },
  { state: "UNDERSTAND", label: "Understood" },
  { state: "PLAN", label: "Ranked" },
  { state: "APPROVAL", label: "Your yes" },
  { state: "EXECUTE", label: "Done" },
  { state: "VERIFY", label: "Verified" },
  { state: "REPORT", label: "Reported" },
];

const time = (at: string) =>
  new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** The states recorded by the server for the current move. Each opens on what happened and when. */
export function Timeline({ state, events }: { state: RunState; events: RunEvent[] }) {
  const failedAfter = events.at(-2)?.state;
  const position = STEPS.findIndex((step) => step.state === (state === "FAILED" ? failedAfter : state));

  return (
    <details className="group">
      <summary className="list-none rounded-xl [&::-webkit-details-marker]:hidden" aria-label="Progress, open for details">
        <span role="list" className="flex">
          {STEPS.map((step, index) => {
            const failed = state === "FAILED" && index === position;
            const reached = index < position || (index === position && state === "REPORT");
            const active = index === position && !reached;
            const color = failed ? "bg-alarm" : active && state === "APPROVAL" ? "bg-pollen" : reached || active ? "bg-morpho" : "bg-line";
            return (
              <span role="listitem" key={step.state} aria-current={active ? "step" : undefined} className="flex-1 pr-1">
                <span className={`block h-1 rounded-full transition-colors duration-700 ${color} ${active && !failed && state !== "APPROVAL" ? "animate-pulse" : ""}`} />
                <span
                  className={`mt-2 text-sm ${active ? "block" : "hidden sm:block"} ${
                    active || reached ? "text-ink" : "text-mist/60"
                  } whitespace-nowrap`}
                >
                  {failed ? "Stopped" : step.label}
                </span>
              </span>
            );
          })}
        </span>
      </summary>
      <ol className="mt-4 space-y-1.5 border-t border-line pt-4 text-sm text-mist">
        {events.map((event, index) => (
          <li key={index} className="flex gap-4">
            <time dateTime={event.at} className="shrink-0 tabular-nums">
              {time(event.at)}
            </time>
            <span>{event.detail}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}
