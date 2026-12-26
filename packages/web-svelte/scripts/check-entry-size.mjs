// Size gate (GH-775, applied to the Svelte build since GH-1153): fails the build when the entry chunk (the module script of dist/index.html) is over its budget.
// Everything heavy (katex, mermaid, shiki, @pierre/diffs, CodeMirror, the dialogs and panels) is a lazy chunk; a static import that
// pulls one back into the entry shows up here. Raise a budget only with a reason in the commit; prefer a lazy import.
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";

/**
 * Bytes. Set from the Svelte build that replaced React (GH-1153) plus about 5% headroom: entry chunk 1,047,162 raw / 249,121 brotli
 * (budgets 1,100,000 / 262,000); the whole first load (the entry and every chunk dist/index.html links to as a module script or
 * modulepreload) 2,365,929 raw (budget 2,485,000). The entry is bigger than React's (912 KiB) because main.ts mounts the app statically,
 * where React lazy-loaded App into a preloaded chunk: the first load is what the user waits for, and it is 1% smaller than React's.
 * GH-725: first load budget 2,485,000 -> 2,490,000 (+5 KB): the Continue on Side strings (en and vi, about 65 keys, always in the entry like every message) and its two small transcript cards; the dialog itself is a lazy chunk.
 * GH-1326: first load budget 2,490,000 -> 2,390,000: only the English catalog is in the first load, another language is a lazy chunk (2,274,686 raw, plus about 5%).
 * Entry raw budget 1,100,000 -> 1,082,000: the user code painter with shiki's language list and the addon effect host are lazy chunks (1,095,544 -> 1,052,457 raw, plus about 30 KB).
 * Raise a budget only with a reason in the commit; prefer a lazy import.
 */
export const BUDGET = { raw: 1_082_000, br: 262_000, initial: 2_390_000 };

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
    console.error(`${line}\nbundle over budget: ${r.over.join(", ")}. A static import probably pulls a lazy module back in; make it lazy (import()).`);
    process.exit(1);
  }
  console.log(line);
}
