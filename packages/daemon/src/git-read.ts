// What the Assistant's `git_status` and `git_diff` read (docs/spec.md "Assistant: observe"): this computer and, for the Hub, a Side.
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import type { GitReadResult } from "@claude-ui/protocol";
import { WorktreeError, gitAheadBehind, gitDiff, gitNames, gitPatch, gitStatus, gitTopOf, pinScope, repoPath } from "./git.ts";

export const MAX_FILES = 300;
export const MAX_DIFF = 20_000;

/** `p` below `dir`, "/" separated: "" is `dir` itself, undefined is outside. */
export const below = (dir: string, p: string) => (p === dir ? "" : p.startsWith(dir.endsWith(sep) ? dir : dir + sep) ? p.slice(dir.length).split(sep).filter(Boolean).join("/") : undefined);

/** `p` as the disk spells it: a case-insensitive volume (macOS) finds `/app/SECRET` for `/app/secret`, and `realpathSync` keeps the asked spelling. A missing end stays as asked. */
const spelled = (p: string): string => {
  try {
    return realpathSync.native(p);
  } catch {
    const up = dirname(p);
    return up === p ? p : join(spelled(up), basename(p));
  }
};
/** One form for every letter case and Unicode form of a path. */
const fold = (p: string) => p.normalize("NFD").toLowerCase().toUpperCase().normalize("NFD");

/**
 * Whether a path git names (relative to `top`) is one of `folders` or inside one. Git keeps the spelling of the commit, which may differ from the disk
 * in letter case and Unicode form: the disk says which folder a name is. A folder that is gone from the disk (its deleted files remain) is compared folded.
 */
function matcher(top: string, folders: readonly string[]) {
  const real = folders.map(spelled);
  const rels = (list: readonly string[]) => list.map((f) => below(fold(top), fold(f))).filter((r) => r !== undefined);
  const depths = new Set(rels([...folders, ...real]).map((r) => r.split("/").length));
  const gone = new Set(rels(real.filter((f) => !existsSync(f))));
  const known = new Map<string, boolean>();
  const is = (name: string) => {
    let disk: string | undefined;
    try {
      disk = realpathSync.native(join(top, name));
    } catch {
      // gone
    }
    return disk === undefined ? gone.has(fold(name)) : real.includes(disk);
  };
  /** The leading part of `path` that is one of the folders. */
  return (path: string): string | undefined => {
    const parts = path.split("/").filter(Boolean);
    for (const n of depths) {
      if (n > parts.length) continue;
      const name = parts.slice(0, n).join("/");
      if (!known.has(name)) known.set(name, is(name));
      if (known.get(name)) return name;
    }
    return undefined;
  };
}

/**
 * The repository of `cwd`, limited to the Project folder `within` and without the folders of `hide` inside it (Projects without access; any other folder in it is ignored).
 * `cwd` outside `within` or inside a hidden folder is refused. null outside a work tree.
 */
export async function readGit(cwd: string, a: { what: "status" | "diff"; within: string; hide: readonly string[]; file?: string; staged?: boolean }, allowed: (p: string) => boolean): Promise<GitReadResult["read"]> {
  cwd = spelled(cwd);
  const root = spelled(a.within);
  // As stored too: a folder replaced by a link keeps its committed files under the old name.
  const hide = a.hide.filter((h) => below(root, spelled(h)) || below(fold(root), fold(h)));
  // A symlink or another spelling inside the Project may point into another one.
  if (below(root, cwd) === undefined || hide.some((h) => below(spelled(h), cwd) !== undefined)) throw new WorktreeError("bad_request", "The folder is outside the project.");
  const top = await gitTopOf(cwd);
  if (!top) return null;
  const only = below(top, root) || undefined; // undefined: the repository is inside the Project
  const names = only || hide.length ? await gitNames(cwd, allowed) : [];
  if (!names) return null;
  const inOnly = matcher(top, only ? [root] : []);
  const inHidden = matcher(top, hide);
  const spellings = (of: (path: string) => string | undefined, disk: (string | undefined)[]) => [...new Set([...disk, ...names.map(of)].filter((n) => !!n))];
  let file = a.file === undefined ? undefined : repoPath(a.file);
  // Git on macOS stores composed names unless told otherwise.
  if (file !== undefined && !names.includes(file) && names.includes(file.normalize("NFC"))) file = file.normalize("NFC");
  // Positive pathspecs add up: a file outside the Project folder must not be added next to it.
  if (file !== undefined && only && !inOnly(file)) throw new WorktreeError("bad_request", "The file is outside the project folder.");
  const paths = [
    ...(file !== undefined ? [file] : spellings(inOnly, [only])).map((n) => `:(top,literal)${n}`),
    ...spellings(inHidden, hide.map((h) => below(top, spelled(h)))).map((n) => `:(top,exclude,literal)${n}`),
  ];
  if (a.what === "diff") {
    const r = await gitPatch(cwd, { allowed, paths, staged: a.staged, max: MAX_DIFF });
    return r && { diff: r.patch, ...(r.truncated && { truncated: true }) };
  }
  const [st, ab, diff] = await Promise.all([gitStatus(cwd, { allowed }), gitAheadBehind(cwd, allowed), pinScope(() => gitDiff(cwd, { base: "head", allowed, paths }))]);
  if (!st || !diff) return null;
  const word = { A: "added", D: "deleted", M: "modified", R: "renamed" } as const;
  // Git may compose the pathspecs (macOS), so the names it returns are checked again.
  const shown = diff.files.filter((f) => !inHidden(f.path));
  const files = shown.slice(0, MAX_FILES).map((f) => ({ path: f.path, status: f.untracked ? "untracked" : word[f.status] }));
  return { branch: st.branch, ahead: ab?.ahead ?? 0, behind: ab?.behind ?? 0, files, ...((shown.length > MAX_FILES || diff.truncated) && { truncated: true }) };
}
