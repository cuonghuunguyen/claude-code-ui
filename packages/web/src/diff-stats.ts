import { createTwoFilesPatch, formatPatch, structuredPatch, type StructuredPatch } from "diff";

export type LineStats = { added: number; removed: number };

/** A diff of more changed lines (added + removed) than this is "large": no stats from the diff library, no diff drawn until asked. */
export const LARGE_DIFF_LINES = 1000;
/** Upper bound of one stats diff. The edit-length cap is the main bound; this one guards the shapes the cap does not (long lines). */
export const DIFF_TIMEOUT_MS = 50;
/** Upper bound of the diff behind "Load anyway": beyond it the patch is the whole file replaced. */
export const LOAD_TIMEOUT_MS = 1000;

/** Lines of a text: its newlines, plus one for an unterminated last line; 0 for the empty text. */
export function lineCount(text: string): number {
  if (!text) return 0;
  let n = 0;
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) n++;
  return text.endsWith("\n") ? n : n + 1;
}

/** Whether stats (undefined: not computed, the diff is too large) describe a large diff. */
export const isLargeStats = (s: LineStats | undefined): boolean => !!s && s.added + s.removed > LARGE_DIFF_LINES;

/**
 * Added and removed line counts between two texts, the same counts @pierre/diffs gets from `parseDiffFromFile` (both read the
 * `diff` package's patch). It is a module of its own because the library's renderer is a lazy chunk (diffs.tsx) while the stats are
 * needed synchronously, for every tool card header and Changes row.
 *
 * Bounded: undefined when the diff is large (more than LARGE_DIFF_LINES changed lines) or too slow. A file added or removed whole is
 * counted without a diff. The search cost of the library grows with the square of the changed lines, so a rewritten large file would
 * otherwise freeze the page.
 */
export function lineStats(name: string, before: string, after: string): LineStats | undefined {
  if (before === after) return { added: 0, removed: 0 };
  if (!before) return { added: lineCount(after), removed: 0 };
  if (!after) return { added: 0, removed: lineCount(before) };
  const b = lineCount(before);
  const a = lineCount(after);
  // The edit distance is at least the difference of the lengths.
  if (Math.abs(a - b) > LARGE_DIFF_LINES) return undefined;
  // A fresh options object per call: the library writes into it.
  const patch = structuredPatch(name, name, before, after, undefined, undefined, { maxEditLength: LARGE_DIFF_LINES, timeout: DIFF_TIMEOUT_MS });
  if (!patch) return undefined;
  let added = 0;
  let removed = 0;
  for (const h of patch.hunks)
    for (const l of h.lines) {
      if (l.startsWith("+")) added++;
      else if (l.startsWith("-")) removed++;
    }
  return { added, removed };
}

const linesOf = (text: string): string[] => {
  if (!text) return [];
  const lines = text.split("\n");
  if (text.endsWith("\n")) lines.pop();
  return lines;
};

/** Both sides have lines and no line is on both. */
function disjointLines(before: string, after: string): boolean {
  const old = linesOf(before);
  const next = linesOf(after);
  if (!old.length || !next.length) return false;
  const seen = new Set(old);
  return !next.some((l) => seen.has(l));
}

/** The patch that replaces the whole of `before` with `after`: every old line removed, every new line added, no diff search. */
export function wholeFilePatch(oldName: string, newName: string, before: string, after: string): string {
  const old = linesOf(before);
  const next = linesOf(after);
  const lines = [
    ...old.map((l) => `-${l}`),
    ...(old.length && !before.endsWith("\n") ? ["\\ No newline at end of file"] : []),
    ...next.map((l) => `+${l}`),
    ...(next.length && !after.endsWith("\n") ? ["\\ No newline at end of file"] : []),
  ];
  const patch: StructuredPatch = {
    oldFileName: oldName,
    newFileName: newName,
    oldHeader: undefined,
    newHeader: undefined,
    // Start 1 also for an empty side: the formatter prints it as 0 there.
    hunks: [{ oldStart: 1, oldLines: old.length, newStart: 1, newLines: next.length, lines }],
  };
  return formatPatch(patch);
}

/**
 * The unified patch of two texts for the diff renderer: the library's own patch, or the whole file replaced when its search takes
 * longer than LOAD_TIMEOUT_MS (a large rewrite). The renderer gets the same patch as from `parseDiffFromFile` for every diff the search finishes.
 */
export function boundedPatch(oldName: string, newName: string, before: string, after: string): string {
  // No line in common: the diff search can only end in the whole file replaced, after up to LOAD_TIMEOUT_MS of searching.
  if (disjointLines(before, after)) return wholeFilePatch(oldName, newName, before, after);
  return createTwoFilesPatch(oldName, newName, before, after, undefined, undefined, { timeout: LOAD_TIMEOUT_MS }) ?? wholeFilePatch(oldName, newName, before, after);
}

/** Whether a diff is drawn only on request, and the stats for its notice. `known`: stats from elsewhere (git numstat), skips the line diff. */
export function diffGuard(name: string, before: string, after: string, known?: LineStats): { large: boolean; stats?: LineStats } {
  if (before === after) return { large: false, stats: { added: 0, removed: 0 } };
  const stats = known ?? lineStats(name, before, after);
  return { large: !stats || isLargeStats(stats), stats };
}
