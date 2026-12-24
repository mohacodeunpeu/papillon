import { useId, type CSSProperties } from "react";

const FOREWING = "M2,-9 C14,-38 52,-74 88,-66 C101,-62 95,-38 80,-21 C64,-4 34,3 2,-1 Z";
const HINDWING = "M2,1 C28,0 58,4 65,21 C71,38 55,59 39,57 C23,54 9,30 2,9 Z";
const VEINS = [
  "M4,-7 C30,-32 58,-52 84,-58",
  "M4,-6 C34,-24 62,-36 88,-42",
  "M4,-4 C34,-13 60,-19 80,-22",
  "M4,3 C28,8 48,14 63,24",
  "M4,5 C24,18 42,34 52,49",
  "M4,7 C16,26 28,44 38,55",
];

/** Turns a receipt's SHA-256 into a stable list of numbers between 0 and 1. */
function numbersFrom(hash: string): number[] {
  return (hash.match(/.{2}/g) ?? []).map((pair) => parseInt(pair, 16) / 255);
}

interface Props {
  /** 0 is folded, 1 is fully open. */
  open: number;
  /** Microphone level from 0 to 1. The wings beat with the voice. */
  level?: number;
  /** A receipt hash. It draws a wing pattern that belongs to that result alone. */
  hash?: string;
  className?: string;
}

export function Butterfly({ open, level = 0, hash, className }: Props) {
  const id = useId();
  const seed = hash ? numbersFrom(hash) : [];
  const at = (index: number, fallback: number) => seed[index] ?? fallback;
  const hue = hash ? 190 + at(0, 0) * 75 : 212;
  const spread = Math.max(0.16, Math.min(1, 0.2 + open * 0.8 - level * 0.45));

  const spots = Array.from({ length: 6 }, (_, index) => {
    const along = index / 5;
    return {
      x: 84 - along * 22 + at(index + 1, 0.5) * 5,
      y: -55 + along * 32,
      r: 1 + at(index + 7, 0.35) * 2.4,
    };
  });

  const wing = (
    <g>
      <path d={HINDWING} fill={`url(#${id}-hind)`} stroke="#0a1230" strokeWidth="2.5" />
      <path d={FOREWING} fill={`url(#${id}-fore)`} stroke="#0a1230" strokeWidth="2.5" />
      <g fill="none" stroke="#071028" strokeOpacity="0.55" strokeWidth="0.9">
        {VEINS.map((vein) => (
          <path key={vein} d={vein} />
        ))}
      </g>
      {spots.map((spot, index) => (
        <circle key={index} cx={spot.x} cy={spot.y} r={spot.r} fill="#eaf4ff" fillOpacity="0.85" />
      ))}
      {hash && (
        <circle
          cx={40 + at(14, 0) * 8}
          cy={30 + at(15, 0) * 8}
          r={4 + at(16, 0) * 4}
          fill={`hsl(${30 + at(17, 0) * 25} 95% 68%)`}
          stroke="#0a1230"
          strokeWidth="2"
        />
      )}
    </g>
  );

  const side = (direction: 1 | -1): CSSProperties => ({
    transform: `scaleX(${direction * spread})`,
    transformOrigin: "0 0",
    transition: level > 0 ? "transform 90ms linear" : "transform 900ms cubic-bezier(.2,.8,.2,1)",
  });

  return (
    <svg viewBox="-104 -84 208 156" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-fore`} gradientUnits="userSpaceOnUse" cx="18" cy="-14" r="92">
          <stop offset="0" stopColor={`hsl(${hue - 18} 100% 80%)`} />
          <stop offset="0.45" stopColor={`hsl(${hue} 96% 58%)`} />
          <stop offset="0.78" stopColor={`hsl(${hue + 16} 85% 36%)`} />
          <stop offset="1" stopColor="#0a1230" />
        </radialGradient>
        <radialGradient id={`${id}-hind`} gradientUnits="userSpaceOnUse" cx="14" cy="10" r="66">
          <stop offset="0" stopColor={`hsl(${hue - 14} 95% 70%)`} />
          <stop offset="0.55" stopColor={`hsl(${hue + 6} 88% 48%)`} />
          <stop offset="1" stopColor="#0a1230" />
        </radialGradient>
      </defs>
      <g style={side(1)}>{wing}</g>
      <g style={side(-1)}>{wing}</g>
      <g fill="none" stroke="#c9d6f2" strokeWidth="1.1" strokeLinecap="round">
        <path d="M-1,-15 C-5,-30 -13,-38 -19,-41" />
        <path d="M1,-15 C5,-30 13,-38 19,-41" />
      </g>
      <ellipse cx="0" cy="4" rx="3" ry="20" fill="#c9d6f2" />
      <circle cx="0" cy="-15" r="3.6" fill="#c9d6f2" />
    </svg>
  );
}
