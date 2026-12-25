"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { genomeOf } from "./stage/genome";
import { HEIGHT, paintWings, TOP, WIDTH } from "./stage/wings";

const pictures = new Map<string, Promise<string>>();
let lastJob: Promise<unknown> = Promise.resolve();

/** Paints one butterfly per frame, so a large garden never freezes the page. */
function pictureOf(hash = ""): Promise<string> {
  const known = pictures.get(hash);
  if (known) return known;
  const job = lastJob.then(
    () =>
      new Promise<string>((resolve) => {
        requestAnimationFrame(() => resolve(paintWings(genomeOf(hash), 3.5)?.toDataURL() ?? ""));
      }),
  );
  lastJob = job;
  pictures.set(hash, job);
  return job;
}

interface Props {
  /** 0 is folded, 1 is fully open. */
  open?: number;
  /** A receipt hash. It draws the butterfly that belongs to that result. */
  hash?: string;
  /** Beats slowly while at rest. */
  alive?: boolean;
  className?: string;
}

/** The same painted wings as the particle butterfly, as a still picture that can beat its wings. */
export function Butterfly({ open = 1, hash, alive = false, className }: Props) {
  const [wings, setWings] = useState("");
  useEffect(() => {
    // Painting needs a browser canvas, so it happens after the first render.
    let current = true;
    void pictureOf(hash).then((picture) => current && setWings(picture));
    return () => {
      current = false;
    };
  }, [hash]);

  const { tempo, phase } = genomeOf(hash);
  const spread = Math.max(0.16, Math.min(1, 0.2 + open * 0.8));
  const beat: CSSProperties | undefined = alive
    ? { animation: `flap ${tempo}s ease-in-out ${-phase * tempo}s infinite`, transformOrigin: "0 0" }
    : undefined;

  return (
    <svg viewBox={`${-WIDTH} ${-TOP} ${WIDTH * 2} ${HEIGHT}`} className={className} aria-hidden="true">
      {wings &&
        ([1, -1] as const).map((side) => (
          <g key={side} transform={`scale(${side * spread} 1)`}>
            <g style={beat}>
              <image href={wings} x="0" y={-TOP} width={WIDTH} height={HEIGHT} />
            </g>
          </g>
        ))}
      <g fill="none" stroke="#c9d6f2" strokeWidth="1" strokeLinecap="round">
        <path d="M-1,-15 C-5,-30 -13,-38 -19,-42" />
        <path d="M1,-15 C5,-30 13,-38 19,-42" />
      </g>
      <g fill="#c9d6f2">
        <circle cx="-19" cy="-42" r="1.5" />
        <circle cx="19" cy="-42" r="1.5" />
        <ellipse cx="0" cy="4" rx="2.8" ry="20" />
        <circle cx="0" cy="-15" r="3.3" />
      </g>
    </svg>
  );
}
