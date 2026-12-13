// Pure parts of file-links.tsx (file references in markdown): path resolution, reference detection and the remark plugin that keeps relative links through the sanitizer.
// The React (file-links.tsx) and the Svelte port share them.
import { baseName, inDir, isWinPath, joinPath, relPath, sepOf, withSep } from "./paths.ts";

/** A relative (or absolute) target as a path inside `root`, "." and ".." resolved; undefined when it leaves `root`. */
export function resolveIn(target: string, base: string, root: string): string | undefined {
  let t = target.split(/[?#]/)[0]!;
  try {
    t = decodeURIComponent(t);
  } catch {
    // keep the raw text
  }
  if (!t) return;
  // A leading "/" outside the root is relative to the root, as on GitHub (`/docs/logo.png`).
  const rootAbs = t.startsWith("/") && !isWinPath(root) && !inDir(t, root);
  const full = rootAbs ? withSep(root) + t.slice(1) : t.startsWith("/") || isWinPath(t) ? t : withSep(base) + t;
  const parts = full.split(/[\\/]/);
  const out: string[] = [parts[0]!];
  for (const p of parts.slice(1)) {
    if (p === "..") {
      if (out.length > 1) out.pop();
    } else if (p && p !== ".") out.push(p);
  }
  const path = out.join(sepOf(root));
  return inDir(path, root) && path.length > root.replace(/[\\/]$/, "").length ? path : undefined;
}

/**
 * The files a markdown image `target` may name, in the order to try: an absolute path outside `root` first as it is
 * (a screenshot in Claude's scratchpad or the session's uploads folder; the daemon decides whether it may be served),
 * then as relative to `root` (GitHub style, `/docs/logo.png`). Any other target: resolveIn's one path.
 */
export function imagePaths(target: string, base: string, root: string): string[] {
  const t = percentDecoded(target.split(/[?#]/)[0]!);
  const inRoot = resolveIn(target, base, root);
  if (!t.startsWith("/") || isWinPath(root) || inDir(t, root) || t.split("/").includes("..")) return inRoot ? [inRoot] : [];
  return inRoot ? [t, inRoot] : [t];
}

export const percentDecoded = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** An explicit link target (not a guess from prose): `resolveIn`'s path, the line of a `#LN` suffix. */
export function linkRef(target: string, base: string, root: string): { path: string; line?: number } | undefined {
  const path = resolveIn(target, base, root);
  const m = /#L(\d+)(?:-L?\d+)?$/.exec(target);
  return path ? { path, ...(m && Number(m[1]) > 0 && { line: Number(m[1]) }) } : undefined;
}

/** Extensions that make a bare word a file ("process.env", "JSON.parse" and "e.g" stay text); a name with a path separator needs none of these. */
export const SOURCE_EXT = new Set(
  "ts tsx js jsx mjs cjs json jsonc md mdx py rs go java kt kts c h cc cpp hpp cs rb php sh bash zsh yml yaml toml ini css scss less html vue svelte sql txt xml gradle swift lock".split(" "),
);

/**
 * `text` as a file inside `root`: `path` (absolute, `base` for a relative one) and the line of a `:N`, `:N:M`, `:N-M`, `#LN` or `#LN-M` suffix.
 * Undefined for anything else: prose, URLs, option flags, `..` paths, paths outside `root`.
 */
export function fileRef(text: string, base: string, root = base): { path: string; line?: number } | undefined {
  let s = text.trim();
  if (!s || /[\s*?<>|"]/.test(s) || s.includes("://") || /^[-@~]/.test(s)) return;
  let line: number | undefined;
  const suffix = /(?::(\d+)(?::\d+|-\d+)?|#L(\d+)(?:-L?\d+)?)$/.exec(s);
  if (suffix) {
    line = Number(suffix[1] ?? suffix[2]) || undefined;
    s = s.slice(0, suffix.index);
  }
  const parts = s.split(/[\\/]/);
  if (parts.includes("..")) return;
  const ext = /\.([A-Za-z0-9]{1,10})$/.exec(parts.at(-1)!)?.[1];
  if (!ext || !/[A-Za-z]/.test(ext)) return;
  if (parts.length === 1 && !SOURCE_EXT.has(ext.toLowerCase())) return;
  const path = s.startsWith("/") || isWinPath(s) ? s : joinPath(base, s.replace(/^\.\//, ""));
  if (!inDir(path, root) || path.length <= root.replace(/[\\/]$/, "").length) return;
  return { path, ...(line && { line }) };
}

/**
 * A bare file name (`path` directly under `cwd`) looked up in the project with `search` (`fs.search`: paths relative to `cwd`):
 * `open` the one file of that name, `pick` among several, or it is `missing`. Undefined when `path` has a folder.
 */
export async function resolveBareName(path: string, cwd: string, search: (query: string) => Promise<string[]>): Promise<{ open: string } | { pick: string } | { missing: string } | undefined> {
  const name = relPath(path, cwd);
  if (name === path || /[\\/]/.test(name)) return;
  // Case-insensitive: fs.search is on macOS; a file at the root itself is the one meant, as before.
  const hits = (await search(name)).filter((h) => !h.endsWith("/") && baseName(h).toLowerCase() === name.toLowerCase());
  const root = hits.find((h) => h === name);
  if (root) return { open: joinPath(cwd, root) };
  return hits.length === 1 ? { open: joinPath(cwd, hits[0]!) } : hits.length ? { pick: name } : { missing: name };
}

export const FILE_LINK = "streamdown:file/";

/**
 * Streamdown's sanitizer drops a relative link without "./" and flattens "./x" to "/x"; "streamdown:" is a protocol it lets through.
 * So a relative link's target travels as `streamdown:file/<encoded target>` and `FileAnchor` decodes it.
 */
export function fileLinks() {
  const walk = (node: { type?: string; url?: unknown; children?: unknown[] }) => {
    if ((node.type === "link" || node.type === "image") && typeof node.url === "string" && node.url && !node.url.startsWith("#") && !node.url.startsWith("//") && !/^[a-z][a-z\d+.-]+:/i.test(node.url))
      node.url = FILE_LINK + encodeURIComponent(node.url);
    for (const c of node.children ?? []) walk(c as typeof node);
  };
  return walk;
}
