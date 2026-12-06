// Size gate (GH-775): fails the build when the entry chunk (the module script of dist/index.html) is over its budget.
// Everything heavy (katex, mermaid, shiki, @pierre/diffs, CodeMirror, the dialogs and panels) is a lazy chunk; a static import that
// pulls one back into the entry shows up here. Raise a budget only with a reason in the commit; prefer a lazy import.
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";

/**
 * Bytes. Set from the GH-775 build plus about 5% headroom: entry chunk 893,167 raw / 226,553 brotli; the whole first load (the entry and
 * every chunk dist/index.html links to as a module script or modulepreload) 2,245,997 raw.
 */
// GH-1015: first load budget +4_000 B for two recommendation rules (about 2.2 KB; they must be in the entry, the rules table is read by the App at load).
// GH-1019: first load budget +2_000 B for the in-place Quick compact (gate "task", card mode, prompt box lock; used at load by the App and the menu).
// GH-1131: first load budget +13_000 B: the React Compiler runtime calls of the two opted-in components (about 5.6 KB) and the 775 B that main was already over.
// GH-1112: first load budget +1_000 B: the glue of Open file by path that the App needs at load (the #open-file hash handler, the read grant check, standalone tab refs, the English strings); the dialogs and the file tab view are lazy chunks (first load 2,380,499 B).
// GH-1138: first load budget +1_000 B: outcomeStale, setPointStale and the App effect that feeds the Point outcome state to the Discussion panel row (about 1 KB; the App needs them at load, the panel and footer are lazy; first load 2,381,100 B).
// GH-1134: first load budget +9_000 B: the sidebar search with @ filters that the sidebar needs at load (search box, chips, tag parser, the groupByCwd filter matching, the English strings; first load 2,389,974 B). The suggestion list logic (names, values, narrowing) is the lazy chunk session-suggest, fetched on the first `@`.
// GH-1153: first load budget +1_000 B: the hook/logic split for the Svelte port (`*-react.ts` hooks, `*-logic.ts` pure parts) adds about 640 B of chunk
// import/export glue; the set of first-load modules is the old one plus the split files (no lazy module came back), first load 2,391,492 B.
// The entry chunk itself: +2,817 B raw and +1,022 B brotli against the merge base (930,596 / 238,668 -> 933,413 / 239,690 B), inside the raw 940,000 and brotli 240,000 budgets (310 B brotli left).
export const BUDGET = { raw: 940_000, br: 240_000, initial: 2_392_000 };

export function entryOf(dist) {
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const m = /<script[^>]*type="module"[^>]*src="([^"]+)"/.exec(html) ?? /<script[^>]*src="([^"]+)"[^>]*type="module"/.exec(html);
  if (!m) throw new Error(`no module script in ${join(dist, "index.html")}`);
  return join(dist, m[1].replace(/^\//, ""));
}

export function entrySize(dist) {
  const file = entryOf(dist);
  const raw = statSync(file).size;
  const br = brotliCompressSync(readFileSync(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
  return { file, raw, br };
}

/** Raw bytes of every script the first load fetches: the entry and its modulepreload links (a shared chunk the entry imports statically). */
export function initialSize(dist) {
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const urls = new Set([...html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="(\/[^"]+\.js)"/g)].map((m) => m[1]));
  return [...urls].reduce((n, u) => n + statSync(join(dist, u)).size, 0);
}

export function check(dist, budget = BUDGET) {
  const { file, raw, br } = entrySize(dist);
  const initial = initialSize(dist);
  const over = [
    raw > budget.raw && `entry raw ${raw} > ${budget.raw}`,
    br > budget.br && `entry brotli ${br} > ${budget.br}`,
    initial > budget.initial && `first load ${initial} > ${budget.initial}`,
  ].filter(Boolean);
  return { file, raw, br, initial, over };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
  const r = check(dist);
  const line = `entry chunk ${r.file.split("/").pop()}: raw ${r.raw} B (budget ${BUDGET.raw}), brotli ${r.br} B (budget ${BUDGET.br}); first load ${r.initial} B (budget ${BUDGET.initial})`;
  if (r.over.length) {
    console.error(`${line}\nbundle over budget: ${r.over.join(", ")}. A static import probably pulls a lazy module back in; make it lazy (React.lazy or import()).`);
    process.exit(1);
  }
  console.log(line);
}
