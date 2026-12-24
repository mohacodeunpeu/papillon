/**
 * Every receipt has its own butterfly. The SHA-256 of the result is read as a genome that sets
 * the species colours, the outline of the wings, the margin, the band, the spots and the eyespots.
 * The same hash always draws the same butterfly.
 */
export interface Palette {
  /** From the body to the edge of the wing. */
  tones: readonly [string, string, string, string];
  margin: string;
  rim: string;
  spot: string;
  eye: string;
}

const PALETTES: readonly Palette[] = [
  // Morpho
  { tones: ["#d8fbff", "#63d8ff", "#2388ff", "#1b3fc4"], margin: "#060d2c", rim: "#7fd0ff", spot: "#ffffff", eye: "#ffc76b" },
  // Emerald swallowtail
  { tones: ["#eafff0", "#6ff5bd", "#12b98c", "#0b6470"], margin: "#04211f", rim: "#8dffd8", spot: "#eaffd9", eye: "#ffd36b" },
  // Purple emperor
  { tones: ["#f5ecff", "#bd9dff", "#7c56ff", "#4323bd"], margin: "#120a3c", rim: "#c9b3ff", spot: "#ffffff", eye: "#ff9d70" },
  // Rose glasswing
  { tones: ["#fff0f8", "#ffa3dd", "#e552b3", "#84309f"], margin: "#2a0b45", rim: "#ffc3ea", spot: "#ffeaf6", eye: "#ffe08a" },
  // White morpho
  { tones: ["#ffffff", "#dcf0ff", "#a9cdf0", "#6388c4"], margin: "#1a2748", rim: "#eef8ff", spot: "#ffffff", eye: "#6fd6ff" },
  // Sunset moth
  { tones: ["#f6ffd6", "#a7f56a", "#1fcfa0", "#1373b8"], margin: "#081c46", rim: "#8ff3ff", spot: "#fff6c2", eye: "#ff86a8" },
];

const FOREWINGS = [
  // Broad
  "M2,-9 C14,-38 52,-74 88,-66 C101,-62 95,-38 80,-21 C64,-4 34,3 2,-1 Z",
  // Rounded
  "M2,-9 C10,-44 44,-75 74,-70 C96,-65 98,-42 84,-24 C68,-5 36,4 2,-1 Z",
  // Falcate, with a drawn-out tip
  "M2,-9 C18,-36 56,-68 98,-74 C104,-72 92,-54 86,-42 C80,-26 78,-20 70,-14 C52,-1 30,3 2,-1 Z",
] as const;

const HINDWINGS = [
  // Round
  "M2,1 C28,0 58,4 65,21 C71,38 55,59 39,57 C23,54 9,30 2,9 Z",
  // Scalloped
  "M2,1 C30,-1 60,3 68,17 C71,24 66,27 68,33 C68,40 61,41 60,47 C57,54 50,52 46,58 C40,63 34,57 30,57 C18,52 8,30 2,9 Z",
  // Swallow-tailed
  "M2,1 C30,0 60,4 67,20 C70,32 62,42 55,48 C54,60 60,74 55,86 C52,92 46,90 46,83 C46,70 43,62 36,57 C22,52 9,30 2,9 Z",
  // Long
  "M2,1 C26,0 50,6 58,22 C64,38 58,62 44,72 C32,76 22,60 15,44 C9,31 5,20 2,9 Z",
] as const;

export interface Genome {
  palette: Palette;
  fore: string;
  hind: string;
  /** Hue shift in degrees, so that two butterflies of one species still differ. */
  tint: number;
  margin: number;
  band: { at: number; width: number } | null;
  spots: { count: number; size: number; inset: number };
  eyes: { at: number; size: number }[];
  /** Seed for the fine scales. */
  seed: number;
  /** Seconds for one beat, and where in the beat it starts. */
  tempo: number;
  phase: number;
}

const WILD: Genome = {
  palette: PALETTES[0]!,
  fore: FOREWINGS[0],
  hind: HINDWINGS[0],
  tint: 0,
  margin: 5.5,
  band: null,
  spots: { count: 8, size: 1.5, inset: 0.1 },
  eyes: [
    { at: 0.38, size: 3.2 },
    { at: 0.52, size: 3.8 },
  ],
  seed: 7,
  tempo: 3.4,
  phase: 0,
};

export function genomeOf(hash?: string): Genome {
  const bytes = (hash?.match(/[0-9a-f]{2}/gi) ?? []).map((pair) => parseInt(pair, 16));
  if (bytes.length < 16) return WILD;
  const byte = (index: number) => bytes[index] ?? 0;
  const pick = <T,>(index: number, choices: readonly T[]) => choices[byte(index) % choices.length] as T;
  const range = (index: number, low: number, high: number) => low + (byte(index) / 255) * (high - low);
  return {
    palette: pick(0, PALETTES),
    fore: pick(1, FOREWINGS),
    hind: pick(2, HINDWINGS),
    tint: range(3, -13, 13),
    margin: range(4, 3, 9.5),
    band: byte(5) % 2 === 0 ? { at: range(6, 0.46, 0.66), width: range(7, 4, 10) } : null,
    spots: { count: 5 + (byte(8) % 7), size: range(9, 1, 2.3), inset: range(10, 0.08, 0.15) },
    eyes: Array.from({ length: byte(11) % 4 }, (_, index) => ({
      at: 0.3 + index * 0.13 + range(12, 0, 0.06),
      size: range(13, 2.6, 5.6) * (1 - index * 0.14),
    })),
    seed: byte(14) * 256 + byte(15),
    tempo: range(16, 2.8, 4.6),
    phase: range(17, 0, 1),
  };
}
