"use client";

import { useEffect, useState } from "react";
import type { Run } from "@/lib/domain";
import { languageOf, type LanguageCode } from "@/lib/languages";
import type { PlanProgress } from "@/lib/sarvam/plan";
import { StagePlace } from "./stage/stage";

const ROW = 60;
/** Long enough to see the order change. Any tap skips it. */
const HOLD_MS = 3000;

interface Props {
  heard: string;
  language: LanguageCode;
  progress: PlanProgress | null;
  /** Set once the plan is checked and ranked. */
  run: Run | null;
  onDone: () => void;
}

/**
 * What the model writes appears as it is written. Then the fixed rules rank it, the order
 * changes in front of the user, and one move is left.
 */
export function PlanReveal({ heard, language, progress, run, onDone }: Props) {
  const [ranked, setRanked] = useState(false);
  useEffect(() => {
    if (!run) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rank = setTimeout(() => setRanked(true), calm ? 0 : 1000);
    const done = setTimeout(onDone, calm ? 600 : HOLD_MS);
    return () => {
      clearTimeout(rank);
      clearTimeout(done);
    };
  }, [run, onDone]);

  const written = progress?.titles ?? [];
  const place = (title: string) => {
    const index = written.indexOf(title);
    return index < 0 ? written.length : index;
  };
  // Rows keep the order they were written in, and only move once the ranking is shown.
  const rows = run
    ? [...run.tasks].sort((a, b) => place(a.title) - place(b.title)).map((task) => ({ title: task.title, score: task.priority, id: task.id }))
    : written.map((title) => ({ title, score: null, id: title }));

  return (
    <main className="mx-auto max-w-3xl px-5 pb-24" onClick={run ? onDone : undefined}>
      <StagePlace form={run ? (ranked ? 0.47 : 0.3) : 0.1 + Math.min(4, rows.length) * 0.045} className="h-[34svh] w-full" />
      <h1 role="status" className="mt-4 text-center text-3xl font-semibold sm:text-4xl">
        {run ? "One goes first" : rows.length > 0 ? "Pulling it apart" : "Listening to what matters"}
      </h1>
      <blockquote lang={languageOf(language).html} className="mx-auto mt-3 line-clamp-3 max-w-xl text-center text-mist">“{heard}”</blockquote>
      {run?.mode === "demo" && <p className="mt-2 text-center text-sm text-pollen">Guided demo. Scripted plan, no Sarvam call.</p>}
      <ol aria-label="Tasks found" lang={languageOf(language).html} className="relative mx-auto mt-8 max-w-xl" style={{ height: rows.length * ROW }}>
        {rows.map((row, index) => {
          const rank = run && ranked ? run.tasks.findIndex((task) => task.id === row.id) : index;
          const first = ranked && rank === 0;
          return (
            <li
              key={index}
              className={`arrive absolute inset-x-0 flex items-center gap-4 rounded-2xl border px-5 py-3 transition-all duration-700 ${
                first ? "border-pollen bg-pollen/12 text-ink" : ranked ? "border-line/50 text-mist/70" : "border-line bg-dusk/70"
              }`}
              style={{ top: rank * ROW, height: ROW - 10, animationDelay: `${index * 90}ms`, animationFillMode: "backwards" }}
            >
              <span className="flex-1 truncate">{row.title}</span>
              {ranked && row.score !== null && <span className="tabular-nums">{row.score}</span>}
            </li>
          );
        })}
      </ol>
    </main>
  );
}
