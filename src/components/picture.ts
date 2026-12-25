import type { Receipt } from "@/lib/domain";
import { genomeOf } from "./stage/genome";
import { paintWings, TOP } from "./stage/wings";

const SIZE = 1080;

export function download(name: string, content: Blob): void {
  const url = URL.createObjectURL(content);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Safari starts the download after this function returns, so the address has to live a little longer.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * A square picture of the butterfly for the user to keep or share.
 * It leaves out what the action was about, because that is private.
 */
export async function savePicture(receipt: Receipt): Promise<void> {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const pen = canvas.getContext("2d");
  const wings = paintWings(genomeOf(receipt.evidence.sha256), 8);
  if (!pen || !wings) throw new Error("No canvas");
  await document.fonts.ready;

  const night = pen.createRadialGradient(SIZE / 2, 430, 40, SIZE / 2, 430, 760);
  night.addColorStop(0, "#1a3a8f");
  night.addColorStop(0.45, "#0b1433");
  night.addColorStop(1, "#070a14");
  pen.fillStyle = night;
  pen.fillRect(0, 0, SIZE, SIZE);

  const scale = 4.3;
  const [width, height] = [(wings.width / 8) * scale, (wings.height / 8) * scale];
  for (const side of [1, -1]) {
    pen.save();
    pen.translate(SIZE / 2, 430);
    pen.scale(side, 1);
    pen.shadowColor = "#3b86ff";
    pen.shadowBlur = 60;
    pen.drawImage(wings, 0, -TOP * scale, width, height);
    pen.restore();
  }
  pen.fillStyle = "#dbe6ff";
  pen.beginPath();
  pen.ellipse(SIZE / 2, 430 + 4 * scale, 2.8 * scale, 20 * scale, 0, 0, Math.PI * 2);
  pen.fill();

  pen.textAlign = "center";
  pen.fillStyle = "#eef3ff";
  pen.font = '700 66px "Bricolage Grotesque Variable", sans-serif';
  pen.fillText("I didn’t plan it. I did it.", SIZE / 2, 920);
  pen.fillStyle = "#a3b0cc";
  pen.font = '400 30px "Instrument Sans Variable", sans-serif';
  const day = new Date(receipt.completedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  pen.fillText(`PAPILLON  ${day}  ${receipt.evidence.sha256.slice(0, 8)}${receipt.mode === "demo" ? "  demo" : ""}`, SIZE / 2, 980);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("No picture");
  download(`papillon-${receipt.evidence.sha256.slice(0, 8)}.png`, blob);
}
