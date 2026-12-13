// The project's instruction files as context for OpenCode auto mode's classifier (GH-1208). Found the way OpenCode finds them for a session folder: walking up from the
// folder to the project root (the nearest ancestor with `.git`, else the folder itself), each directory contributes its AGENTS.md, or CLAUDE.md when it has none; plus the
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
  for (let dir = cwd; ; dir = dirname(dir)) {
    const name = FILE_NAMES.find((n) => isFile(join(dir, n)));
    if (name) found.push(join(dir, name));
    configs.push(...configEntries(dir, root));
    if (dir === root || dirname(dir) === dir) break;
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
      // A configured entry may not leave the project through a symlink either.
      if (configs.includes(f) && (relative(realRoot, real).startsWith("..") || isAbsolute(relative(realRoot, real)))) continue;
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
  let left = cap;
  const files = discoverInstructionFiles(cwd);
  for (const f of files) {
    if (left <= 0) {
      lines.push(JSON.stringify({ file: relative(root, f).split(sep).join("/") || f, text: "", truncated: true }));
      continue;
    }
    const head = readHead(f, left);
    if (!head) continue;
    left -= head.text.length;
    lines.push(JSON.stringify({ file: relative(root, f).split(sep).join("/") || f, text: head.text, ...(head.cut ? { truncated: true } : {}) }));
  }
  return lines.join("\n");
}
