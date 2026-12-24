import { genomeOf, type Genome } from "./genome";

/** Size of one painted wing pair, in wing units. The body is at x = 0. */
export const WIDTH = 106;
export const TOP = 80;
export const HEIGHT = 176;

const VEINS = [
  "M4,-7 C30,-32 58,-52 90,-64",
  "M4,-6 C34,-24 62,-36 94,-44",
  "M4,-5 C34,-15 60,-22 84,-26",
  "M4,-4 C30,-6 50,-10 70,-9",
  "M4,3 C28,6 48,12 68,22",
  "M4,5 C24,18 42,32 60,46",
  "M4,6 C18,24 32,42 48,78",
  "M4,7 C12,24 20,40 30,58",
];

/** Small and repeatable, so the same hash paints the same scales on every device. */
function random(seed: number): () => number {
  let state = seed + 0x9e3779b9;
  return () => {
    state = Math.imul(state ^ (state >>> 15), state | 1);
    state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
    return ((state ^ (state >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Points along the outer edge of a wing, pulled towards the body by `inset`. */
function edge(outline: string, from: number, to: number, count: number, inset: number): [number, number][] {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", outline);
  const length = path.getTotalLength();
  return Array.from({ length: count }, (_, index) => {
    const { x, y } = path.getPointAtLength(length * (from + ((to - from) * index) / Math.max(1, count - 1)));
    return [x * (1 - inset), y * (1 - inset)];
  });
}

function paintWing(pen: CanvasRenderingContext2D, genome: Genome, outline: string, hind: boolean) {
  const { palette, margin, band, spots, eyes } = genome;
  const wing = new Path2D(outline);
  const noise = random(genome.seed + (hind ? 1 : 0));
  const reach = hind ? 72 : 98;
  const [x, y] = hind ? [10, 9] : [12, -12];

  pen.save();
  pen.clip(wing);
  const fill = pen.createRadialGradient(x, y, 0, x, y, reach);
  palette.tones.forEach((tone, index) => fill.addColorStop([0, 0.24, 0.58, 0.92][index] ?? 1, tone));
  pen.fillStyle = fill;
  pen.fillRect(0, -TOP, WIDTH, HEIGHT);

  // Rows of scales run outwards from the body and catch the light.
  for (let index = 0; index < 340; index += 1) {
    const angle = (hind ? -0.1 : -1.35) + noise() * 1.6;
    const start = 8 + noise() * reach * 0.8;
    const length = 5 + noise() * 16;
    pen.strokeStyle = noise() > 0.45 ? "#ffffff" : palette.margin;
    pen.globalAlpha = 0.04 + noise() * 0.13;
    pen.lineWidth = 0.4 + noise() * 0.7;
    pen.beginPath();
    pen.moveTo(x + Math.cos(angle) * start, y + Math.sin(angle) * start);
    pen.lineTo(x + Math.cos(angle) * (start + length), y + Math.sin(angle) * (start + length));
    pen.stroke();
  }

  if (band) {
    pen.globalAlpha = 0.85;
    pen.strokeStyle = palette.tones[0];
    pen.lineWidth = band.width;
    pen.beginPath();
    pen.arc(x, y, reach * band.at, -1.7, 1.7);
    pen.stroke();
    pen.globalAlpha = 0.35;
    pen.lineWidth = band.width * 1.9;
    pen.stroke();
  }

  pen.globalAlpha = 0.92;
  pen.strokeStyle = palette.margin;
  pen.lineWidth = margin * 2;
  pen.stroke(wing);
  // The margin fades towards the body, where the wings are brightest.
  const root = pen.createRadialGradient(x, y, 0, x, y, reach * 0.42);
  root.addColorStop(0, palette.tones[0]);
  root.addColorStop(1, `${palette.tones[1]}00`);
  pen.fillStyle = root;
  pen.fillRect(0, -TOP, WIDTH, HEIGHT);
  pen.globalAlpha = 1;
  pen.lineWidth = 1.5;
  for (const vein of VEINS) pen.stroke(new Path2D(vein));
  pen.globalAlpha = 0.28;
  pen.strokeStyle = palette.rim;
  pen.lineWidth = 0.5;
  pen.translate(0.9, -0.9);
  for (const vein of VEINS) pen.stroke(new Path2D(vein));
  pen.translate(-0.9, 0.9);
  pen.globalAlpha = 1;

  const dot = (cx: number, cy: number, radius: number, color: string) => {
    pen.fillStyle = color;
    pen.beginPath();
    pen.arc(cx, cy, radius, 0, Math.PI * 2);
    pen.fill();
  };
  const row = hind ? edge(outline, 0.32, 0.62, Math.max(4, spots.count - 2), spots.inset) : edge(outline, 0.4, 0.66, spots.count, spots.inset);
  row.forEach(([cx, cy], index) => dot(cx, cy, spots.size * (1 - (index / row.length) * 0.35), palette.spot));
  if (hind) {
    for (const eye of eyes) {
      const [[cx, cy] = [0, 0]] = edge(outline, eye.at, eye.at, 1, 0.27);
      dot(cx, cy, eye.size * 1.35, palette.margin);
      dot(cx, cy, eye.size, palette.eye);
      dot(cx, cy, eye.size * 0.5, palette.margin);
      dot(cx - eye.size * 0.14, cy - eye.size * 0.14, eye.size * 0.17, "#ffffff");
    }
  }
  pen.restore();

  pen.strokeStyle = palette.rim;
  pen.lineWidth = 0.9;
  pen.stroke(wing);
}

/** Paints the right-hand wings. The left side is always their mirror image. */
export function paintWings(genome: Genome, detail: number): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(WIDTH * detail);
  canvas.height = Math.round(HEIGHT * detail);
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) return null;
  pen.scale(detail, detail);
  pen.translate(0, TOP);
  if (genome.tint) pen.filter = `hue-rotate(${genome.tint}deg)`;
  paintWing(pen, genome, genome.hind, true);
  paintWing(pen, genome, genome.fore, false);
  return canvas;
}

/** Floats per particle: wing position (2), colour (3), kind (1), random (4). */
export const STRIDE = 10;
export const KIND = { wing: 0, body: 1, mote: 2, glow: 3 } as const;

const DETAIL = 6;

/** Samples a whole butterfly. Bright parts attract more particles, which draws veins and edges. */
export function sampleButterfly(count: number, hash?: string): Float32Array | null {
  const canvas = paintWings(genomeOf(hash), DETAIL);
  const picture = canvas?.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height);
  if (!picture) return null;
  const { data, width, height } = picture;
  const particles = new Float32Array(count * STRIDE);
  const motes = Math.round(count * 0.03);
  const body = Math.round(count * 0.035);
  // A few large, faint particles are the light around the wings.
  const glows = Math.round(count * 0.012);

  for (let index = 0; index < count; index += 1) {
    let x = 0;
    let y = 0;
    let color: [number, number, number] = [0.8, 0.9, 1];
    let kind: number = KIND.wing;

    if (index < motes) {
      kind = KIND.mote;
    } else if (index < motes + body) {
      kind = KIND.body;
      if (index % 3 === 0) {
        // Two curved antennae, thicker at the tip.
        const along = Math.random();
        const side = index % 2 === 0 ? 1 : -1;
        const club = along > 0.92 ? 1.6 : 0.3;
        x = side * (1 + 18 * along ** 1.4) + (Math.random() - 0.5) * club;
        y = -15 - 27 * along + (Math.random() - 0.5) * club;
      } else {
        const angle = Math.random() * Math.PI * 2;
        const radius = Math.sqrt(Math.random());
        x = Math.cos(angle) * radius * 2.8;
        y = 4 + Math.sin(angle) * radius * 21;
      }
    } else {
      if (index < motes + body + glows) kind = KIND.glow;
      for (let attempt = 0; attempt < 60; attempt += 1) {
        const column = Math.floor(Math.random() * width);
        const row = Math.floor(Math.random() * height);
        const at = (row * width + column) * 4;
        if ((data[at + 3] ?? 0) < 128) continue;
        const [red, green, blue] = [data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0];
        const light = (red * 0.3 + green * 0.5 + blue * 0.2) / 255;
        if (Math.random() > 0.04 + light * 1.3) continue;
        color = [red / 255, green / 255, blue / 255];
        x = (column / DETAIL) * (index % 2 === 0 ? 1 : -1);
        y = row / DETAIL - TOP;
        break;
      }
    }
    particles.set(
      [x / 100, -y / 100, ...color, kind, Math.random(), Math.random(), Math.random(), Math.random()],
      index * STRIDE,
    );
  }
  return particles;
}
