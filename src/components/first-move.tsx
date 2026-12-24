"use client";

import { useCallback, useState, type ReactNode } from "react";
import { findBlanks, type Action, type Run, type Task } from "@/lib/domain";
import { VoiceAnswer } from "./voice-answer";

const APPROVE_LABEL: Record<Action["tool"], string> = {
  create_event: "Create this calendar block",
  draft_reply: "Save this reply",
  write_document: "Save this document",
  focus_sprint: "Start the sprint",
  create_task: "Save this task",
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm text-mist">{label}</span>
      {children}
    </label>
  );
}

function ActionFields({ action, onChange }: { action: Action; onChange: (action: Action) => void }) {
  switch (action.tool) {
    case "create_event":
      return (
        <>
          <Field label="Event">
            <input
              className="field"
              value={action.title}
              maxLength={120}
              onChange={(event) => onChange({ ...action, title: event.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-[1.6fr_1fr]">
            <Field label="Starts">
              <input
                type="datetime-local"
                className="field"
                value={action.startLocal}
                onChange={(event) => onChange({ ...action, startLocal: event.target.value })}
              />
            </Field>
            <Field label="Minutes">
              <input
                type="number"
                inputMode="numeric"
                min={5}
                max={480}
                step={5}
                className="field"
                value={action.durationMinutes || ""}
                onChange={(event) => onChange({ ...action, durationMinutes: Number(event.target.value) })}
              />
            </Field>
          </div>
          <Field label="Agenda">
            <textarea
              className="field"
              rows={4}
              value={action.notes}
              maxLength={2000}
              onChange={(event) => onChange({ ...action, notes: event.target.value })}
            />
          </Field>
        </>
      );
    case "draft_reply":
      return (
        <>
          <Field label="To (optional)">
            <input
              className="field"
              value={action.to}
              maxLength={200}
              autoComplete="off"
              onChange={(event) => onChange({ ...action, to: event.target.value })}
            />
          </Field>
          <Field label="Subject">
            <input
              className="field"
              value={action.subject}
              maxLength={200}
              onChange={(event) => onChange({ ...action, subject: event.target.value })}
            />
          </Field>
          <Field label="Reply">
            <textarea
              className="field"
              rows={9}
              value={action.body}
              maxLength={5000}
              onChange={(event) => onChange({ ...action, body: event.target.value })}
            />
          </Field>
        </>
      );
    case "write_document":
      return (
        <>
          <Field label="Document">
            <input
              className="field"
              value={action.title}
              maxLength={160}
              onChange={(event) => onChange({ ...action, title: event.target.value })}
            />
          </Field>
          <Field label="Text">
            <textarea
              className="field leading-relaxed"
              rows={14}
              value={action.body}
              maxLength={8000}
              onChange={(event) => onChange({ ...action, body: event.target.value })}
            />
          </Field>
        </>
      );
    case "focus_sprint":
      return (
        <>
          <div className="grid gap-4 sm:grid-cols-[2.4fr_1fr]">
            <Field label="Only this">
              <input
                className="field"
                value={action.title}
                maxLength={160}
                onChange={(event) => onChange({ ...action, title: event.target.value })}
              />
            </Field>
            <Field label="Minutes">
              <input
                type="number"
                inputMode="numeric"
                min={5}
                max={60}
                step={5}
                className="field"
                value={action.durationMinutes || ""}
                onChange={(event) => onChange({ ...action, durationMinutes: Number(event.target.value) })}
              />
            </Field>
          </div>
          <Field label="First steps">
            <textarea
              className="field"
              rows={3}
              value={action.notes}
              maxLength={2000}
              onChange={(event) => onChange({ ...action, notes: event.target.value })}
            />
          </Field>
        </>
      );
    case "create_task":
      return (
        <>
          <Field label="Task">
            <input
              className="field"
              value={action.title}
              maxLength={160}
              onChange={(event) => onChange({ ...action, title: event.target.value })}
            />
          </Field>
          <Field label="Notes">
            <textarea
              className="field"
              rows={3}
              value={action.notes}
              maxLength={2000}
              onChange={(event) => onChange({ ...action, notes: event.target.value })}
            />
          </Field>
        </>
      );
  }
}

interface Props {
  run: Run;
  task: Task;
  busy: boolean;
  onApprove: (action: Action) => void;
  onSkip: () => void;
  autoListen: boolean;
  onListen: () => void;
  onRun: (run: Run) => void;
}

export function FirstMove({ run, task, busy: working, onApprove, onSkip, autoListen, onListen, onRun }: Props) {
  const [action, setAction] = useState<Action>(task.action);
  const [answering, setAnswering] = useState(false);
  const busy = working || answering;
  const onChange = useCallback((changed: Action) => setAction(changed), []);
  const held = run.tasks.filter((other) => other.status === "queued");
  const blanks = findBlanks(action);

  return (
    <section aria-labelledby="move" className="panel arrive border-pollen/50">
      <p className="font-semibold text-pollen">{run.receipts.length > 0 ? "Next move" : "First move"}</p>
      <h2 id="move" className="mt-2 text-3xl font-semibold leading-tight sm:text-4xl">
        {task.title}
      </h2>
      <p className="mt-3 text-lg text-mist">{task.reason}</p>

      {run.mode === "live" && (
        <VoiceAnswer
          runId={run.id}
          taskId={task.id}
          action={action}
          disabled={working}
          autoListen={autoListen}
          onListen={onListen}
          onBusy={setAnswering}
          onRun={onRun}
          onChange={onChange}
        />
      )}

      <form
        className="mt-7 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          onApprove(action);
        }}
      >
        <ActionFields action={action} onChange={setAction} />
        {blanks.length > 0 && (
          <p role="status" className="text-pollen">
            Fill in {blanks.join(", ")} before you approve.
          </p>
        )}
        <div className="flex flex-col gap-3 pt-2 sm:flex-row">
          <button type="submit" className="button-approve" disabled={busy || blanks.length > 0}>
            {APPROVE_LABEL[action.tool]}
          </button>
          {held.length > 0 && (
            <button type="button" className="button-plain" disabled={busy} onClick={onSkip}>
              Not this one
            </button>
          )}
        </div>
        <p className="text-sm text-mist">
          Nothing happens until you approve.
          {action.tool === "focus_sprint" && " You do the work. PAPILLON keeps the time and stays with you."}
          {action.tool === "draft_reply" && " PAPILLON saves the reply and never sends it."}
        </p>
      </form>

      <details className="mt-6 border-t border-line pt-4 text-mist">
        <summary className="py-1 hover:text-ink">Why this one, and what is on hold</summary>
        <p className="mt-3">
          Urgency {task.urgency} of 5, impact {task.impact} of 5, about {task.effortMinutes} min of your time
          {task.deadline && `, due ${task.deadline}`}. {run.mode === "demo" ? "The demo script sets these." : "Sarvam 105B estimates these."} Fixed rules turn them into a
          score of {task.priority} out of 100, and the highest score goes first.
        </p>
        {held.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {held.map((other) => (
              <li key={other.id} className="flex justify-between gap-4">
                <span>{other.title}</span>
                <span className="tabular-nums">{other.priority}</span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}
