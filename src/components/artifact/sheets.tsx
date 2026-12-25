"use client";

import { useState } from "react";
import { fillBlank, findBlanks, type Action } from "@/lib/domain";
import { CalendarSheet } from "./calendar-sheet";
import { GrowingText, TextBlock } from "./text-block";

type Of<T extends Action["tool"]> = Extract<Action, { tool: T }>;
interface SheetProps<T extends Action["tool"]> {
  action: Of<T>;
  onChange: (action: Of<T>) => void;
}

function LetterSheet({ action, onChange }: SheetProps<"draft_reply">) {
  return (
    <div className="sheet px-6 py-6 sm:px-9 sm:py-8">
      <div className="space-y-2 border-b border-[#0d1530]/15 pb-5">
        <label className="flex items-baseline gap-3">
          <span className="w-16 shrink-0 text-sm text-[#4a567a]">To</span>
          <input
            className="paper-field"
            value={action.to}
            maxLength={200}
            placeholder="Name or address, optional"
            autoComplete="off"
            onChange={(event) => onChange({ ...action, to: event.target.value })}
          />
        </label>
        <label className="flex items-baseline gap-3">
          <span className="w-16 shrink-0 text-sm text-[#4a567a]">Subject</span>
          <input
            className="paper-field font-semibold"
            value={action.subject}
            maxLength={200}
            onChange={(event) => onChange({ ...action, subject: event.target.value })}
          />
        </label>
      </div>
      <div className="pt-6 text-lg">
        <TextBlock label="Reply" value={action.body} maxLength={5000} onChange={(body) => onChange({ ...action, body })} />
      </div>
    </div>
  );
}

function DocumentSheet({ action, onChange }: SheetProps<"write_document">) {
  return (
    <div className="sheet px-6 py-7 sm:px-10 sm:py-10">
      <GrowingText
        label="Document title"
        value={action.title}
        maxLength={160}
        onChange={(title) => onChange({ ...action, title: title.replace(/\n/g, " ") })}
        className="font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl"
      />
      <div className="mt-6">
        <TextBlock label="Text" value={action.body} maxLength={8000} onChange={(body) => onChange({ ...action, body })} />
      </div>
    </div>
  );
}

function SprintSheet({ action, onChange }: SheetProps<"focus_sprint">) {
  const minutes = action.durationMinutes || 5;
  const set = (next: number) => onChange({ ...action, durationMinutes: Math.max(5, Math.min(60, next)) });
  return (
    <div className="sheet grid items-center gap-8 px-6 py-8 sm:grid-cols-[auto_1fr] sm:px-9">
      <div className="mx-auto flex flex-col items-center">
        <svg viewBox="-60 -60 120 120" className="size-52" aria-hidden="true">
          {Array.from({ length: 60 }, (_, index) => (
            <line
              key={index}
              y1={index % 5 === 0 ? -56 : -54}
              y2="-46"
              transform={`rotate(${index * 6})`}
              stroke={index < minutes ? "#2f7dff" : "#0d153026"}
              strokeWidth={index % 5 === 0 ? 2.6 : 1.5}
              strokeLinecap="round"
            />
          ))}
          <text textAnchor="middle" y="12" className="fill-[#0d1530] font-display text-[40px] font-bold">
            {minutes}
          </text>
        </svg>
        <div className="mt-2 flex items-center gap-3">
          <button type="button" className="paper-step" aria-label="Five minutes less" onClick={() => set(minutes - 5)}>
            −
          </button>
          <span className="text-sm text-[#4a567a]">minutes</span>
          <button type="button" className="paper-step" aria-label="Five minutes more" onClick={() => set(minutes + 5)}>
            +
          </button>
        </div>
      </div>
      <div className="space-y-5">
        <div className="paper-label">
          Only this
          <GrowingText
            label="Only this"
            value={action.title}
            maxLength={160}
            onChange={(title) => onChange({ ...action, title: title.replace(/\n/g, " ") })}
            className="font-display text-2xl font-semibold leading-snug"
          />
        </div>
        <div className="paper-label">
          First steps
          <GrowingText
            label="First steps"
            value={action.notes}
            maxLength={2000}
            onChange={(notes) => onChange({ ...action, notes })}
          />
        </div>
      </div>
    </div>
  );
}

function TaskSheet({ action, onChange }: SheetProps<"create_task">) {
  return (
    <div className="sheet flex gap-5 px-6 py-8 sm:px-9">
      <span aria-hidden="true" className="mt-1.5 size-7 shrink-0 rounded-full border-[2.5px] border-[#2f7dff]" />
      <div className="flex-1 space-y-4">
        <GrowingText
          label="Task"
          value={action.title}
          maxLength={160}
          onChange={(title) => onChange({ ...action, title: title.replace(/\n/g, " ") })}
          className="font-display text-2xl font-semibold leading-snug"
        />
        <GrowingText
          label="Notes"
          value={action.notes}
          maxLength={2000}
          placeholder="Notes"
          onChange={(notes) => onChange({ ...action, notes })}
        />
      </div>
    </div>
  );
}

/** Missing facts are asked for one by one. PAPILLON never guesses a name or a date. */
function Blanks({ action, onChange }: { action: Action; onChange: (action: Action) => void }) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const blanks = findBlanks(action);
  if (blanks.length === 0) return null;
  return (
    <div role="group" aria-label="Missing details" className="mt-5 rounded-2xl border border-pollen/50 bg-night/80 p-5">
      <p className="font-semibold text-pollen">Only you know this</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {blanks.map((blank) => {
          const commit = () => {
            const value = typed[blank]?.trim();
            if (value) onChange(fillBlank(action, blank, value));
          };
          return (
            <label key={blank} className="block">
              <span className="mb-1 block text-sm text-mist">{blank.slice(1, -1)}</span>
              <input
                className="field"
                value={typed[blank] ?? ""}
                maxLength={120}
                onChange={(event) => setTyped({ ...typed, [blank]: event.target.value })}
                onBlur={commit}
                onKeyDown={(event) => event.key === "Enter" && commit()}
              />
            </label>
          );
        })}
      </div>
    </div>
  );
}

/** The prepared result itself, on paper, editable where it stands. */
export function Sheet({ action, onChange }: { action: Action; onChange: (action: Action) => void }) {
  return (
    <>
      {action.tool === "create_event" && <CalendarSheet action={action} onChange={onChange} />}
      {action.tool === "draft_reply" && <LetterSheet action={action} onChange={onChange} />}
      {action.tool === "write_document" && <DocumentSheet action={action} onChange={onChange} />}
      {action.tool === "focus_sprint" && <SprintSheet action={action} onChange={onChange} />}
      {action.tool === "create_task" && <TaskSheet action={action} onChange={onChange} />}
      <Blanks action={action} onChange={onChange} />
    </>
  );
}
