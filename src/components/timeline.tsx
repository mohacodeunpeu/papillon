import type { RunEvent, RunState } from "@/lib/domain";

const STEPS: { state: RunState; label: string }[] = [
  { state: "INPUT", label: "Heard" },
  { state: "UNDERSTAND", label: "Understood" },
  { state: "PLAN", label: "Ranked" },
  { state: "APPROVAL", label: "Your approval" },
  { state: "EXECUTE", label: "Done" },
  { state: "VERIFY", label: "Verified" },
  { state: "REPORT", label: "Reported" },
];

/** Shows the states recorded by the server for the current move, with the real time of each one. */
export function Timeline({ state, events }: { state: RunState; events: RunEvent[] }) {
  const failedAfter = events.at(-2)?.state;
  const position = STEPS.findIndex((step) => step.state === (state === "FAILED" ? failedAfter : state));
  const eventFor = (step: RunState) => events.findLast((event) => event.state === step);

  return (
    <ol aria-label="Progress" className="space-y-0">
      {STEPS.map((step, index) => {
        const failed = state === "FAILED" && index === position;
        const reached = index < position || (index === position && state === "REPORT");
        const active = index === position && !reached && !failed;
        const event = index <= position ? eventFor(step.state) : undefined;
        const waiting = active && step.state === "APPROVAL";
        const dot = failed
          ? "border-alarm bg-alarm"
          : reached
            ? "border-morpho bg-morpho"
            : waiting
              ? "border-pollen bg-pollen"
              : active
                ? "border-morpho animate-pulse"
                : "border-line";
        return (
          <li key={step.state} aria-current={active ? "step" : undefined} className="relative flex gap-4 pb-5 last:pb-0">
            {index < STEPS.length - 1 && (
              <span
                aria-hidden="true"
                className={`absolute left-[6px] top-5 h-[calc(100%-1rem)] w-px ${reached ? "bg-morpho/60" : "bg-line"}`}
              />
            )}
            <span aria-hidden="true" className={`mt-1.5 size-[13px] shrink-0 rounded-full border-2 ${dot}`} />
            <div className={reached || active || failed ? "" : "text-mist/70"}>
              <p className="leading-6">{failed ? "Stopped here" : step.label}</p>
              {event && (
                <p className="text-sm text-mist">
                  {failed ? events.at(-1)?.detail : event.detail}
                  <time dateTime={event.at} className="ml-2 tabular-nums text-mist/80">
                    {new Date(event.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                  </time>
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
