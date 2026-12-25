"use client";

import { useRef, type PointerEvent } from "react";
import type { Action } from "@/lib/domain";
import { addDays, weekday } from "@/lib/time";
import { GrowingText } from "./text-block";

type Block = Extract<Action, { tool: "create_event" }>;

/** Pixels per hour on the day strip. */
const HOUR = 58;
const STEP = 15;
const LENGTHS = [15, 25, 30, 45, 60, 90, 120, 180];

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

function readStart(local: string): { date: string; minutes: number } | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(local);
  return match ? { date: match[1]!, minutes: Number(match[2]) * 60 + Number(match[3]) } : null;
}

/** The page of the user's diary, with the block already in place. Drag it to move it. */
export function CalendarSheet({ action, onChange }: { action: Block; onChange: (action: Block) => void }) {
  const grab = useRef<{ y: number; minutes: number } | null>(null);
  const start = readStart(action.startLocal);
  const length = action.durationMinutes || STEP;
  const minutes = start?.minutes ?? 600;
  const from = Math.max(0, Math.floor(minutes / 60) - 1);
  const to = Math.min(24, Math.max(from + 4, Math.ceil((minutes + length) / 60) + 1));

  const moveTo = (next: number) => {
    if (!start) return;
    const snapped = Math.round(next / STEP) * STEP;
    onChange({ ...action, startLocal: `${start.date}T${clock(Math.max(0, Math.min(24 * 60 - STEP, snapped)))}` });
  };
  const drag = (event: PointerEvent<HTMLElement>) => {
    if (grab.current) moveTo(grab.current.minutes + ((event.clientY - grab.current.y) / HOUR) * 60);
  };

  return (
    <div className="sheet">
      <header className="flex items-end justify-between gap-4 px-6 pt-6 sm:px-8 sm:pt-8">
        <div>
          <p className="font-semibold text-[#2458bd]">{start ? weekday(start.date) : "Pick a day"}</p>
          <p className="font-display text-5xl font-bold leading-none tracking-tight sm:text-6xl">
            {start ? Number(start.date.slice(8)) : "?"}
            <span className="ml-2 text-xl font-semibold tracking-normal sm:text-2xl">
              {start &&
                new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(
                  new Date(`${start.date}T00:00:00Z`),
                )}
            </span>
          </p>
        </div>
        <p className="font-display whitespace-nowrap text-right font-semibold tabular-nums sm:text-2xl">
          {start && `${clock(minutes)} to ${clock(minutes + length)}`}
        </p>
      </header>

      <div className="relative mx-6 mt-6 sm:mx-8" style={{ height: (to - from) * HOUR }}>
        {Array.from({ length: to - from }, (_, index) => (
          <div
            key={from + index}
            className="absolute inset-x-0 border-t border-[#0d1530]/12 text-sm tabular-nums text-[#4a567a]"
            style={{ top: index * HOUR }}
          >
            <span className="relative -top-2.5 bg-[#edf2fd] pr-2">{clock((from + index) * 60)}</span>
          </div>
        ))}
        <div
          className="absolute left-14 right-0 cursor-grab touch-none select-none overflow-hidden rounded-xl bg-gradient-to-br from-[#2f7dff] to-[#1c49c9] text-white shadow-[0_14px_30px_-12px_#1c49c9] active:cursor-grabbing"
          style={{ top: ((minutes - from * 60) / 60) * HOUR, height: Math.max(34, (length / 60) * HOUR) }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            grab.current = { y: event.clientY, minutes };
          }}
          onPointerMove={drag}
          onPointerUp={() => (grab.current = null)}
          onPointerCancel={() => (grab.current = null)}
        >
          <p className="truncate px-4 py-1.5 font-semibold">{action.title || "Untitled"}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-5 gap-y-4 border-t border-dashed border-[#0d1530]/20 px-6 py-6 sm:grid-cols-[1.3fr_1fr_1fr] sm:px-8">
        <label className="paper-label col-span-2 sm:col-span-3">
          Event
          <input
            className="paper-field text-lg font-semibold"
            value={action.title}
            maxLength={120}
            onChange={(event) => onChange({ ...action, title: event.target.value })}
          />
        </label>
        <label className="paper-label col-span-2 sm:col-span-1">
          Day
          <input
            type="date"
            className="paper-field"
            value={start?.date ?? ""}
            onChange={(event) =>
              event.target.value && onChange({ ...action, startLocal: `${event.target.value}T${clock(minutes)}` })
            }
          />
        </label>
        <label className="paper-label">
          Starts
          <input
            type="time"
            step={300}
            className="paper-field"
            value={clock(minutes)}
            onChange={(event) =>
              start && event.target.value && onChange({ ...action, startLocal: `${start.date}T${event.target.value}` })
            }
          />
        </label>
        <label className="paper-label">
          Length
          <select
            className="paper-field"
            value={length}
            onChange={(event) => onChange({ ...action, durationMinutes: Number(event.target.value) })}
          >
            {[...new Set([...LENGTHS, length])]
              .sort((a, b) => a - b)
              .map((value) => (
                <option key={value} value={value}>
                  {value} min
                </option>
              ))}
          </select>
        </label>
        <div className="paper-label col-span-2 sm:col-span-3">
          Agenda
          <GrowingText
            label="Agenda"
            value={action.notes}
            maxLength={2000}
            onChange={(notes) => onChange({ ...action, notes })}
          />
        </div>
        {start && (
          <button
            type="button"
            className="col-span-2 justify-self-start text-sm font-semibold text-[#2458bd] underline underline-offset-4 sm:col-span-3"
            onClick={() => onChange({ ...action, startLocal: `${addDays(start.date, 1)}T${clock(minutes)}` })}
          >
            Move it one day later
          </button>
        )}
      </div>
    </div>
  );
}
