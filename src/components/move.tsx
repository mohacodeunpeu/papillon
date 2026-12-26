"use client";

import { useCallback, useState } from "react";
import { findBlanks, type Action, type Run, type Task } from "@/lib/domain";
import { DEFAULT_LANGUAGE, languageOf } from "@/lib/languages";
import { Sheet } from "./artifact/sheets";
import { VoiceAnswer } from "./voice-answer";

const APPROVE_LABEL: Record<Action["tool"], string> = {
  create_event: "Create this calendar block",
  draft_reply: "Save this reply",
  write_document: "Save this document",
  focus_sprint: "Start the sprint",
  create_task: "Save this task",
};

interface Props {
  run: Run;
  task: Task;
  busy: boolean;
  onApprove: (action: Action) => void;
  onSkip: () => void;
  onLater: () => void;
  autoListen: boolean;
  onListen: () => void;
  onRun: (run: Run) => void;
}

/** The prepared result and the one question that matters: yes, no, or change it. */
export function Move({ run, task, busy: working, onApprove, onSkip, onLater, autoListen, onListen, onRun }: Props) {
  const [action, setAction] = useState<Action>(task.action);
  const [answering, setAnswering] = useState(false);
  const busy = working || answering;
  const onChange = useCallback((changed: Action) => setAction(changed), []);
  const held = run.tasks.filter((other) => other.status === "queued");
  const blanks = findBlanks(action);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onApprove(action);
      }}
      // Enter in a field must never approve anything.
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
      }}
    >
      <div lang={languageOf(run.language).html} className={working ? "folding" : "unfold"}>
        <Sheet action={action} onChange={setAction} />
      </div>

      <div className="mt-6 flex flex-wrap gap-x-6 gap-y-1">
        {held.length > 0 && (
          <button type="button" className="link" disabled={busy} onClick={onSkip}>
            Not this one
          </button>
        )}
        <button type="button" className="link" disabled={busy} onClick={onLater}>
          Keep it for later
        </button>
      </div>

      <details className="mt-3 text-mist">
        <summary className="py-1 hover:text-ink">Why this one first</summary>
        <p className="mt-2 max-w-prose">
          Urgency {task.urgency} of 5, impact {task.impact} of 5, about {task.effortMinutes} min of your time
          {task.deadline && `, due ${task.deadline}`}.{" "}
          {run.mode === "demo" ? "The demo script sets these." : "Sarvam 105B estimates these."} Fixed rules turn them
          into a score of {task.priority} out of 100, and the highest score goes first.
        </p>
      </details>

      <div className="dock">
        <div className="dock-bar">
          {run.mode === "live" ? (
            <VoiceAnswer
              runId={run.id}
              taskId={task.id}
              language={run.language ?? DEFAULT_LANGUAGE}
              action={action}
              disabled={working}
              autoListen={autoListen}
              onListen={onListen}
              onBusy={setAnswering}
              onRun={onRun}
              onChange={onChange}
            />
          ) : (
            <p className="flex-1 pl-2 text-sm text-mist sm:text-base">Nothing happens until you approve.</p>
          )}
          <button
            type="submit"
            className="button-approve min-h-14 w-full sm:w-auto sm:px-8"
            disabled={busy || blanks.length > 0}
          >
            {blanks.length > 0 ? "Fill in the missing details" : APPROVE_LABEL[action.tool]}
          </button>
        </div>
      </div>
    </form>
  );
}
