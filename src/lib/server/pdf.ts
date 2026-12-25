import { constants, inflateSync } from "node:zlib";

const PAGE = /\/Type\s*\/Page(?![A-Za-z])/g;
const MAX_STREAMS = 40;

/**
 * Counts the pages of a PDF, to know the cost before paying for it.
 * Newer files keep their page list in compressed object streams, so those are opened too.
 * Returns Infinity when no page can be found.
 */
export function countPages(file: Buffer): number {
  const raw = file.toString("latin1");
  let pages = raw.match(PAGE)?.length ?? 0;
  for (const [index, match] of [...raw.matchAll(/\/ObjStm\b[^]*?stream\r?\n/g)].entries()) {
    if (index >= MAX_STREAMS) return Infinity;
    try {
      const objects = inflateSync(file.subarray(match.index + match[0].length), {
        finishFlush: constants.Z_SYNC_FLUSH,
        maxOutputLength: 1_000_000,
      });
      pages += objects.toString("latin1").match(PAGE)?.length ?? 0;
    } catch {
      return Infinity;
    }
  }
  return pages || Infinity;
}
