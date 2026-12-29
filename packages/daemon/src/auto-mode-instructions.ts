// The project's instruction files as context for OpenCode auto mode's classifier (GH-1208). Found the way OpenCode finds them for a session folder: walking up from the
// folder to the project root (the nearest ancestor with `.git`, else the folder itself), the first name with a match in any of those folders wins (AGENTS.md everywhere, else CLAUDE.md), as OpenCode's `instructions` module does; plus the
// literal file entries of `instructions` in the project's opencode.json(c) (no globs, no URLs; only files inside the project root, so a repository cannot point the
// classifier's provider at a file elsewhere on the disk). The classifier's own session runs in a neutral folder, so OpenCode itself never puts these files into its prompt.
import { closeSync, existsSync, fstatSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parse } from "jsonc-parser";
import { openChecked, OPEN_READ, readAt, real } from "./fd-check.ts";

/** Characters of instruction text the classifier gets in all; a file cut by it is marked. */
export const INSTRUCTIONS_CAP = 20_000;
const FILE_NAMES = ["AGENTS.md", "CLAUDE.md"];
const CONFIG_NAMES = ["opencode.jsonc", "opencode.json"];
const GLOB = /[*?[\]{}!]/;

export function projectRoot(cwd: string): string {
  for (let dir = cwd; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) return dir;
    if (dirname(dir) === dir) return cwd;
  }
}

const isFile = (p: string) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

/** Up to `max` bytes (default: all) of the regular file at a canonical path, through one checked descriptor; undefined when unreadable, no regular file (a FIFO never blocks) or swapped since the path was resolved. */
function readFile(canonical: string, max = Infinity): Buffer | undefined {
  try {
    const fd = openChecked(canonical, OPEN_READ);
    try {
      const st = fstatSync(fd);
      return st.isFile() ? readAt(fd, 0, Math.min(st.size, max)) : undefined;
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
}

/** Up to `max` characters of the file (UTF-8, read in a bounded way); undefined when unreadable. */
function readHead(canonical: string, max: number): { text: string; cut: boolean } | undefined {
  const bytes = max * 4 + 4;
  const buf = readFile(canonical, bytes);
  if (!buf) return undefined;
  const full = buf.toString("utf8");
  return { text: full.slice(0, max), cut: buf.length === bytes || full.length > max };
}

function configEntries(dir: string, root: string): string[] {
  const out: string[] = [];
  for (const name of CONFIG_NAMES) {
    const file = join(dir, name);
    if (!isFile(file)) continue;
    const canonical = real(file);
    const list = (parse((canonical && readFile(canonical)?.toString("utf8")) || "") as { instructions?: unknown } | undefined)?.instructions;
    if (!Array.isArray(list)) continue;
    for (const e of list) {
      if (typeof e !== "string" || /^[a-z][a-z0-9+.-]*:\/\//i.test(e) || GLOB.test(e) || e.startsWith("~")) continue;
      out.push(isAbsolute(e) ? e : resolve(dir, e));
    }
  }
  return out.filter((p) => !relative(root, p).startsWith("..") && !isAbsolute(relative(root, p)));
}

/** The files, nearest folder first, without duplicates (a symlink between AGENTS.md and CLAUDE.md counts once). `real`: the canonical path that was checked to be in the project; read that one, never `path`. */
function discoverInstructionFiles(cwd: string): { path: string; real: string }[] {
  const root = projectRoot(cwd);
  const found: string[] = [];
  const configs: string[] = [];
  // OpenCode's rule: one name for the whole walk; the first name (AGENTS.md, then CLAUDE.md) with any match in any folder wins.
  const dirs: string[] = [];
  for (let dir = cwd; ; dir = dirname(dir)) {
    dirs.push(dir);
    configs.push(...configEntries(dir, root));
    if (dir === root || dirname(dir) === dir) break;
  }
  for (const name of FILE_NAMES) {
    found.push(...dirs.map((d) => join(d, name)).filter(isFile));
    if (found.length) break;
  }
  const seen = new Set<string>();
  const files: { path: string; real: string }[] = [];
  const realRoot = real(root) ?? root;
  for (const path of [...found, ...configs]) {
    const canonical = isFile(path) ? real(path) : undefined;
    if (!canonical || seen.has(canonical)) continue;
    // No file may leave the project, through a symlink either.
    if (relative(realRoot, canonical).startsWith("..") || isAbsolute(relative(realRoot, canonical))) continue;
    seen.add(canonical);
    files.push({ path, real: canonical });
  }
  return files;
}

/** The paths of those files (`memory.list`). */
export const instructionFiles = (cwd: string) => discoverInstructionFiles(cwd).map((f) => f.path);

/**
 * The classifier prompt's block of project instructions: one JSON record per file (`{"file": "<path relative to the project root>", "text": …, "truncated"?: true}`), so a
 * file's text cannot forge a section or another file's record. "" when there is none. A file cut by the cap says so in its record.
 */
export function readProjectInstructions(cwd: string, cap = INSTRUCTIONS_CAP): string {
  const root = projectRoot(cwd);
  const lines: string[] = [];
  let used = 0; // characters of the block so far, newlines included
  let left = 0; // files left out entirely because the cap was used up
  for (const { path: f, real } of discoverInstructionFiles(cwd)) {
    const file = relative(root, f).split(sep).join("/") || f;
    const room = cap - used - (lines.length ? 1 : 0);
    const bare = JSON.stringify({ file, text: "", truncated: true }).length;
    const head = room > bare ? readHead(real, room - bare) : undefined;
    if (!head) {
      if (room <= bare) left++;
      continue;
    }
    // The cap counts the encoded record (escapes grow the text): shrink the text until the record fits.
    let text = head.text;
    let cut = head.cut;
    let rec = JSON.stringify({ file, text, ...(cut ? { truncated: true } : {}) });
    while (rec.length > room && text.length > 0) {
      text = text.slice(0, Math.max(0, Math.min(text.length - 1, text.length - Math.ceil((rec.length - room) / 6))));
      cut = true;
      rec = JSON.stringify({ file, text, truncated: true });
    }
    used += rec.length + (lines.length ? 1 : 0);
    lines.push(rec);
  }
  // Files left out say so in one last record (it is small and fixed; the cap bounds everything else).
  if (left) lines.push(JSON.stringify({ omitted: left, truncated: true }));
  return lines.join("\n");
}
