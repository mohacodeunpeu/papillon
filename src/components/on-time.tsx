"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { chime, TIME_IS_UP } from "@/lib/chime";
import { EARLY_MS, type OpenWork } from "@/lib/domain";
import { languageOf } from "@/lib/languages";

export type Soon = OpenWork["soon"][number];

const LONGEST_TIMER = 2 ** 31 - 1;

/**
 * The block whose time has come, or null. A tab that stays open changes by itself: it wakes up
 * when a block opens, starts or ends, and `onStart` runs at the start.
 */
export function useOnTime(soon: Soon[], onStart: (block: Soon) => void, onEnd: () => void): { block: Soon; early: boolean } | null {
  const [now, setNow] = useState(() => Date.now());
  const started = useEffectEvent(onStart);
  const ended = useEffectEvent(onEnd);

  useEffect(() => {
    const moments = soon.flatMap((block) => {
      const start = Date.parse(block.startsAt);
      return [
        { at: start - EARLY_MS, tell: () => undefined },
        { at: start, tell: () => started(block) },
        { at: Date.parse(block.endsAt), tell: () => ended() },
      ];
    });
    const next = moments.filter(({ at }) => at > Date.now()).sort((a, b) => a.at - b.at)[0];
    if (!next) return;
    const timer = setTimeout(
      () => {
        setNow(Date.now());
        if (Date.now() >= next.at) next.tell();
      },
      Math.min(LONGEST_TIMER, next.at - Date.now() + 50),
    );
    return () => clearTimeout(timer);
  }, [soon, now]);

  const block = soon.find((candidate) => Date.parse(candidate.startsAt) - EARLY_MS <= now && now < Date.parse(candidate.endsAt));
  return block ? { block, early: now < Date.parse(block.startsAt) } : null;
}

export const ring = () => chime(TIME_IS_UP);

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Takes the place of the headline: the one thing the user promised to do now. */
export function OnTime({
  block,
  early,
  busy,
  onStart,
  onLater,
}: {
  block: Soon;
  early: boolean;
  busy: boolean;
  onStart: () => void;
  onLater: () => void;
}) {
  return (
    <section aria-labelledby="on-time" className="arrive flex flex-col items-center sm:mt-8">
      <p className="text-lg font-semibold text-pollen">{early ? `Starts at ${clock(block.startsAt)}` : "It is time."}</p>
      <h1 id="on-time" lang={languageOf(block.language).html} className="mt-2 max-w-3xl text-4xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl">
        {block.title}
      </h1>
      <p className="mt-4 max-w-xl text-lg text-mist">
        You set this time aside, until {clock(block.endsAt)}. I will stay with you, and you get a receipt for what you did.
      </p>
      {block.mode === "demo" && <p className="mt-2 text-sm text-pollen">Demo data</p>}
      <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
        <button type="button" className="button-approve min-h-14 px-10 text-lg" disabled={busy} onClick={onStart}>
          Start now
        </button>
        <button type="button" className="link" disabled={busy} onClick={onLater}>
          Not now
        </button>
      </div>
    </section>
  );
}
