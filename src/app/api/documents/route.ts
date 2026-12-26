import { NextResponse } from "next/server";
import { readLanguage } from "@/lib/languages";
import { estimate, reserve } from "@/lib/sarvam/budget";
import { createClient } from "@/lib/sarvam/client";
import { MAX_PAGES, readDocument } from "@/lib/sarvam/read-document";
import { EngineError } from "@/lib/engine/engine";
import { getStore, respond, sessionFor } from "@/lib/server/http";
import { countPages } from "@/lib/server/pdf";

export const maxDuration = 60;

/** Vercel refuses request bodies above 4.5 MB. The browser shrinks photos before sending them. */
const MAX_BYTES = 4_000_000;

/** The first bytes decide, because the declared type and the file name can say anything. */
function detect(bytes: Uint8Array): { extension: string; type: string } | null {
  const starts = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte);
  if (starts(0xff, 0xd8, 0xff)) return { extension: "jpg", type: "image/jpeg" };
  if (starts(0x89, 0x50, 0x4e, 0x47)) return { extension: "png", type: "image/png" };
  if (starts(0x25, 0x50, 0x44, 0x46)) return { extension: "pdf", type: "application/pdf" };
  return null;
}

/** Reads a photo, a screenshot or a short PDF. The file is passed on to Sarvam and never stored here. */
export async function POST(request: Request) {
  return respond(async () => {
    const sessionId = await sessionFor(request);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES + 10_000) {
      throw new EngineError("That file is too large.", 413);
    }
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File) || file.size === 0) throw new EngineError("No file was received.", 400);
    if (file.size > MAX_BYTES) throw new EngineError("That file is too large.", 413);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const kind = detect(bytes);
    if (!kind) throw new EngineError("Use a photo, a screenshot or a PDF.", 415);
    const pages = kind.extension === "pdf" ? countPages(Buffer.from(bytes)) : 1;
    if (pages > MAX_PAGES) {
      throw new EngineError(`Only PDFs of up to ${MAX_PAGES} pages work here. Take a photo of the page that matters.`, 413);
    }

    const client = createClient();
    await reserve(getStore(), sessionId, "document", estimate.document(pages));
    const document = new File([bytes], `document.${kind.extension}`, { type: kind.type });
    const text = await readDocument(client, document, readLanguage(form?.get("language")));
    return NextResponse.json({ text });
  });
}
