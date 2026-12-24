"use client";

import { useState } from "react";
import type { OpenWork as Work } from "@/lib/domain";
import { describeLocal } from "@/lib/time";

interface Props {
  work: Work;
  busy: boolean;
  onResume: (runId: string) => void;
  onLetGo: (runId: string) => Promise<void>;
  onHappened: (runId: string, taskId: string) => Promise<void>;
  onMove: (runId: string, taskId: string) => void;
}

const Demo = () => <span className="ml-2 text-sm text-pollen">Demo data</span>;

/** What came back with the user: blocks whose time has passed, and moves still waiting. */
export function OpenWork({ work, busy, onResume, onLetGo, onHappened, onMove }: Props) {
  const [all, setAll] = useState(false);
  if (work.held.length + work.due.length === 0) return null;
  const held = all ? work.held : work.held.slice(0, 3);

  return (
    <section aria-labelledby="open" className="mx-auto mt-12 w-full max-w-2xl text-left">
      <h2 id="open" className="text-2xl font-semibold">
        Where you left off
      </h2>
      <ul className="mt-4 divide-y divide-line border-y border-line">
        {work.due.map((item) => (
          <li key={item.taskId} className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4">
            <p className="min-w-56 flex-1">
              <span className="font-semibold">{item.title}</span>
              {item.mode === "demo" && <Demo />}
              <span className="block text-mist">{describeLocal(item.startLocal)}. Did it happen?</span>
            </p>
            <span className="flex gap-2">
              <button type="button" className="button-plain" disabled={busy} onClick={() => void onHappened(item.runId, item.taskId)}>
                Yes
              </button>
              <button type="button" className="button-plain" disabled={busy} onClick={() => onMove(item.runId, item.taskId)}>
                No, move it
              </button>
            </span>
          </li>
        ))}
        {held.map((item) => (
          <li key={item.runId} className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4">
            <p className="min-w-56 flex-1">
              <span className="font-semibold">{item.title}</span>
              {item.mode === "demo" && <Demo />}
              <span className="block text-mist">
                {item.waiting === 1 ? "Prepared and waiting" : `Prepared and waiting, with ${item.waiting - 1} more behind it`}
              </span>
            </p>
            <span className="flex items-center gap-4">
              <button type="button" className="button-plain" disabled={busy} onClick={() => onResume(item.runId)}>
                Pick it up
              </button>
              <button type="button" className="link" disabled={busy} onClick={() => void onLetGo(item.runId)}>
                Let it go
              </button>
            </span>
          </li>
        ))}
      </ul>
      {!all && work.held.length > held.length && (
        <button type="button" className="link mt-2" onClick={() => setAll(true)}>
          Show {work.held.length - held.length} more
        </button>
      )}
    </section>
  );
}
