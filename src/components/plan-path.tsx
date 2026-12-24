import type { Run, TaskStatus } from "@/lib/domain";

const LOOK: Record<TaskStatus, string> = {
  done: "bg-morpho",
  proposed: "bg-pollen",
  failed: "bg-alarm",
  skipped: "bg-line",
  queued: "bg-line",
};
const WORD: Record<TaskStatus, string> = {
  done: "done",
  proposed: "now",
  failed: "not done",
  skipped: "set aside",
  queued: "on hold",
};

/** The whole plan at a glance, in ranked order. */
export function PlanPath({ run }: { run: Run }) {
  if (run.tasks.length < 2) return null;
  const done = run.tasks.filter((task) => task.status === "done").length;
  return (
    <div className="flex items-center gap-4">
      <ol aria-label="Your plan" className="flex flex-1 gap-1.5">
        {run.tasks.map((task) => (
          <li key={task.id} title={task.title} className={`h-1.5 flex-1 rounded-full transition-colors duration-700 ${LOOK[task.status]}`}>
            <span className="sr-only">
              {task.title}: {WORD[task.status]}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-sm tabular-nums text-mist">
        {done} of {run.tasks.length} done
      </p>
    </div>
  );
}
