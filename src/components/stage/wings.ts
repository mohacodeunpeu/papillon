export const FOREWING = "M2,-9 C14,-38 52,-74 88,-66 C101,-62 95,-38 80,-21 C64,-4 34,3 2,-1 Z";
export const HINDWING = "M2,1 C28,0 58,4 65,21 C71,38 55,59 39,57 C23,54 9,30 2,9 Z";
export const VEINS = [
  "M4,-7 C30,-32 58,-52 84,-58",
  "M4,-6 C34,-24 62,-36 88,-42",
  "M4,-4 C34,-13 60,-19 80,-22",
  "M4,3 C28,8 48,14 63,24",
  "M4,5 C24,18 42,34 52,49",
  "M4,7 C16,26 28,44 38,55",
];

/** Floats per particle: wing position (2), colour (3), kind (1), random (4). */
export const STRIDE = 10;
export const KIND = { wing: 0, body: 1, mote: 2 } as const;

/** Drawing scale, in pixels per wing unit. */
const DETAIL = 6;
const WIDTH = 104;
const TOP = 78;
const HEIGHT = 142;

/** Paints one side of a morpho, so particles can be sampled from a picture and not from a formula. */
function paintWings(): ImageData | null {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * DETAIL;
  canvas.height = HEIGHT * DETAIL;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) return null;
  pen.scale(DETAIL, DETAIL);
  pen.translate(0, TOP);

  const paint = (outline: string, x: number, y: number, radius: number) => {
    const wing = new Path2D(outline);
    const fill = pen.createRadialGradient(x, y, 0, x, y, radius);
    fill.addColorStop(0, "#d8fbff");
    fill.addColorStop(0.22, "#63d8ff");
    fill.addColorStop(0.55, "#2388ff");
    fill.addColorStop(0.8, "#1b3fc4");
    fill.addColorStop(1, "#0b1650");
    pen.fillStyle = fill;
    pen.fill(wing);
    pen.save();
    pen.clip(wing);
    pen.strokeStyle = "#060d2c";
    pen.lineWidth = 9;
    pen.stroke(wing);
    pen.restore();
    pen.strokeStyle = "#6fc4ff";
    pen.lineWidth = 0.9;
    pen.stroke(wing);
  };
  paint(HINDWING, 12, 10, 64);
  paint(FOREWING, 16, -14, 90);

  pen.strokeStyle = "#04081c";
  pen.lineWidth = 1.5;
  for (const vein of VEINS) pen.stroke(new Path2D(vein));

  pen.fillStyle = "#ffffff";
  for (let index = 0; index < 7; index += 1) {
    pen.beginPath();
    pen.arc(87 - index * 3.4, -57 + index * 5.6, 1.5 - index * 0.1, 0, Math.PI * 2);
    pen.fill();
  }
  pen.fillStyle = "#ffc76b";
  for (const [x, y, radius] of [[55, 26, 2.4], [48, 41, 2.8]] as const) {
    pen.beginPath();
    pen.arc(x, y, radius, 0, Math.PI * 2);
    pen.fill();
  }
  return pen.getImageData(0, 0, canvas.width, canvas.height);
}

/** Samples a whole butterfly. Bright parts attract more particles, which draws veins and edges. */
export function sampleButterfly(count: number): Float32Array | null {
  const picture = paintWings();
  if (!picture) return null;
  const { data, width, height } = picture;
  const particles = new Float32Array(count * STRIDE);
  const motes = Math.round(count * 0.03);
  const body = Math.round(count * 0.035);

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
        // Two curved antennae.
        const along = Math.random();
        const side = index % 2 === 0 ? 1 : -1;
        x = side * (1 + 18 * along ** 1.4);
        y = -15 - 27 * along;
      } else {
        const angle = Math.random() * Math.PI * 2;
        const radius = Math.sqrt(Math.random());
        x = Math.cos(angle) * radius * 2.8;
        y = 4 + Math.sin(angle) * radius * 21;
      }
    } else {
      for (let attempt = 0; attempt < 60; attempt += 1) {
        const column = Math.floor(Math.random() * width);
        const row = Math.floor(Math.random() * height);
        const at = (row * width + column) * 4;
        if ((data[at + 3] ?? 0) < 128) continue;
        const [red, green, blue] = [data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0];
        const light = (red * 0.3 + green * 0.5 + blue * 0.2) / 255;
        if (Math.random() > 0.05 + light * 1.3) continue;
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
