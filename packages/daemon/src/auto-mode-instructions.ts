// The project's instruction files as context for OpenCode auto mode's classifier (GH-1208). Found the way OpenCode finds them for a session folder: walking up from the
// folder to the project root (the nearest ancestor with `.git`, else the folder itself), the first name with a match in any of those folders wins (AGENTS.md everywhere, else CLAUDE.md), as OpenCode's `instructions` module does; plus the
// literal file entries of `instructions` in the project's opencode.json(c) (no globs, no URLs; only files inside the project root, so a repository cannot point the
// classifier's provider at a file elsewhere on the disk). The classifier's own session runs in a neutral folder, so OpenCode itself never puts these files into its prompt.
import { existsSync, openSync, closeSync, readSync, realpathSync, statSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parse } from "jsonc-parser";

/** Characters of instruction text the classifier gets in all; a file cut by it is marked. */
export const INSTRUCTIONS_CAP = 20_000;
const FILE_NAMES = ["AGENTS.md", "CLAUDE.md"];
const CONFIG_NAMES = ["opencode.jsonc", "opencode.json"];
const GLOB = /[*?[\]{}!]/;

function projectRoot(cwd: string): string {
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

/** Up to `max` characters of the file (UTF-8, read in a bounded way); undefined when unreadable. */
function readHead(path: string, max: number): { text: string; cut: boolean } | undefined {
  try {
    const fd = openSync(path, "r");
    try {
      const buf = Buffer.alloc(max * 4 + 4);
      const n = readSync(fd, buf, 0, buf.length, 0);
      const full = buf.toString("utf8", 0, n);
      const cut = n === buf.length || full.length > max;
      return { text: full.slice(0, max), cut };
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
}

function configEntries(dir: string, root: string): string[] {
  const out: string[] = [];
  for (const name of CONFIG_NAMES) {
    const file = join(dir, name);
    if (!isFile(file)) continue;
    let json: unknown;
    try {
      json = parse(readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    const list = (json as { instructions?: unknown } | undefined)?.instructions;
    if (!Array.isArray(list)) continue;
    for (const e of list) {
      if (typeof e !== "string" || /^[a-z][a-z0-9+.-]*:\/\//i.test(e) || GLOB.test(e) || e.startsWith("~")) continue;
      out.push(isAbsolute(e) ? e : resolve(dir, e));
    }
  }
  return out.filter((p) => !relative(root, p).startsWith("..") && !isAbsolute(relative(root, p)));
}

/** The files, nearest folder first, without duplicates (a symlink between AGENTS.md and CLAUDE.md counts once). */
export function discoverInstructionFiles(cwd: string): string[] {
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
  const files: string[] = [];
  let realRoot = root;
  try {
    realRoot = realpathSync(root);
  } catch {}
  for (const f of [...found, ...configs]) {
    try {
      if (!isFile(f)) continue;
      const real = realpathSync(f);
      // No file may leave the project, through a symlink either.
      if (relative(realRoot, real).startsWith("..") || isAbsolute(relative(realRoot, real))) continue;
      if (seen.has(real)) continue;
      seen.add(real);
      files.push(f);
    } catch {}
  }
  return files;
}

/**
 * The classifier prompt's block of project instructions: one JSON record per file (`{"file": "<path relative to the project root>", "text": …, "truncated"?: true}`), so a
 * file's text cannot forge a section or another file's record. "" when there is none. A file cut by the cap says so in its record.
 */
export function readProjectInstructions(cwd: string, cap = INSTRUCTIONS_CAP): string {
  const root = projectRoot(cwd);
  const lines: string[] = [];
  let used = 0; // characters of the block so far, newlines included
  let left = 0; // files not (fully) shown because the cap was used up
  for (const f of discoverInstructionFiles(cwd)) {
    const file = relative(root, f).split(sep).join("/") || f;
    const room = cap - used - (lines.length ? 1 : 0);
    const bare = JSON.stringify({ file, text: "", truncated: true }).length;
    const head = room > bare ? readHead(f, room - bare) : undefined;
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
    if (rec.length > room) {
      left++;
      continue;
    }
    used += rec.length + (lines.length ? 1 : 0);
    lines.push(rec);
  }
  // Files left out say so in one last record (it is small and fixed; the cap bounds everything else).
  if (left) lines.push(JSON.stringify({ omitted: left, truncated: true }));
  return lines.join("\n");
}
