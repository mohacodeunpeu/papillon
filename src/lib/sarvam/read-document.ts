import type { SarvamAIClient } from "sarvamai";
import { z } from "zod";
import { DEFAULT_LANGUAGE, type LanguageCode } from "../languages";
import { SarvamFailure, toFailure } from "./errors";

/** A bill or a letter. Longer files cost more and would not fit in one plan. */
export const MAX_PAGES = 3;
export const MAX_TEXT = 6000;

const jobSchema = z.object({ job_id: z.string().min(1) });
const statusSchema = z.object({ status: z.string() });
const resultSchema = z.object({
  documents: z.array(
    z.object({
      pages: z
        .array(
          z.object({
            page_num: z.number().nullish(),
            blocks: z
              .array(z.object({ text: z.string().nullish(), reading_order: z.number().nullish() }))
              .nullish(),
          }),
        )
        .nullish(),
    }),
  ),
});

const READY = new Set(["completed", "partially_completed"]);
const LOST = new Set(["failed", "rejected"]);

/** Tables arrive as HTML. The planner needs the words, not the markup. */
export function plainText(block: string): string {
  return block
    .replace(/<\/(td|th)>\s*<(td|th)[^>]*>/gi, " | ")
    .replace(/<\/(tr|p|div|li|h\d)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/** Sarvam Document AI. It runs as a job, so submit the file, wait for the end, then fetch the text. */
export async function readDocument(
  client: SarvamAIClient,
  file: File,
  language: LanguageCode,
  { deadlineMs = 50_000, pollMs = 1500 }: { deadlineMs?: number; pollMs?: number } = {},
): Promise<string> {
  const options = { timeoutInSeconds: 20, maxRetries: 1 };
  const deadline = Date.now() + deadlineMs;
  try {
    const job = jobSchema.safeParse(
      await client.docAi.parse(
        {
          file: [file],
          // Without a language, Sarvam reads any Indian script. A Hindi speaker's bill can be in Hindi, English or both.
          ...(language === DEFAULT_LANGUAGE && { language }),
          output_format: "md",
          content_type: "mixed",
          auto_orient: true,
        },
        options,
      ),
    );
    if (!job.success) throw new SarvamFailure("bad_response", "document job shape");
    const id = job.data.job_id;

    for (;;) {
      const current = statusSchema.safeParse(await client.docAi.getStatus(id, {}, options));
      if (!current.success) throw new SarvamFailure("bad_response", "document status shape");
      const { status } = current.data;
      if (READY.has(status)) break;
      if (LOST.has(status)) throw new SarvamFailure("unreadable", `document job ${status}`);
      if (Date.now() + pollMs > deadline) throw new SarvamFailure("timeout", "document job still running");
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }

    const result = resultSchema.safeParse(await client.docAi.getResults(id, {}, options));
    if (!result.success) throw new SarvamFailure("bad_response", "document result shape");
    const text = result.data.documents
      .flatMap((document) => document.pages ?? [])
      .sort((a, b) => (a.page_num ?? 0) - (b.page_num ?? 0))
      .flatMap((page) => [...(page.blocks ?? [])].sort((a, b) => (a.reading_order ?? 0) - (b.reading_order ?? 0)))
      .map((block) => plainText(block.text ?? ""))
      .filter(Boolean)
      .join("\n");
    if (text.length < 3) throw new SarvamFailure("unreadable", "document without text");
    return text.slice(0, MAX_TEXT);
  } catch (error) {
    throw toFailure(error);
  }
}
