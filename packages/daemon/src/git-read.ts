// What the Assistant's `git_status` and `git_diff` read (docs/spec.md "Assistant: observe"): this computer and, for the Hub, a Side.
import { realpathSync } from "node:fs";
import { sep } from "node:path";
import type { GitReadResult } from "@claude-ui/protocol";
import { WorktreeError, gitAheadBehind, gitDiff, gitPatch, gitStatus, gitTopOf, pinScope, repoPath } from "./git.ts";

export const MAX_FILES = 300;
export const MAX_DIFF = 20_000;

/** `p` below `dir`, "/" separated: "" is `dir` itself, undefined is outside. */
export const below = (dir: string, p: string) => (p === dir ? "" : p.startsWith(dir.endsWith(sep) ? dir : dir + sep) ? p.slice(dir.length).split(sep).filter(Boolean).join("/") : undefined);

/** `p` as the disk spells it: a case-insensitive volume (macOS) finds `/app/SECRET` for `/app/secret`, and `realpathSync` keeps the asked spelling. */
const spelled = (p: string) => {
  try {
    return realpathSync.native(p);
  } catch {
    return p; // gone
  }
};

/**
 * The repository of `cwd`, limited to the Project folder `within` and without the folders in `hide` (Projects without access).
 * Paths are real paths. `cwd` outside `within` or inside `hide` is refused. null outside a work tree.
 */
export async function readGit(cwd: string, a: { what: "status" | "diff"; within: string; hide: readonly string[]; file?: string; staged?: boolean }, allowed: (p: string) => boolean): Promise<GitReadResult["read"]> {
  cwd = spelled(cwd);
  const root = spelled(a.within);
  const hide = a.hide.map(spelled);
  // A symlink or another spelling inside the Project may point into another one.
  if (below(root, cwd) === undefined || hide.some((h) => below(h, cwd) !== undefined)) throw new WorktreeError("bad_request", "The folder is outside the project.");
  const top = await gitTopOf(cwd);
  if (!top) return null;
  const only = below(top, root) || undefined; // undefined: the repository is inside the Project
  const file = a.file === undefined ? undefined : repoPath(a.file);
  // Positive pathspecs add up: a file outside the Project folder must not be added next to it.
  if (file !== undefined && only && file !== only && !file.startsWith(`${only}/`)) throw new WorktreeError("bad_request", "The file is outside the project folder.");
  const one = file ?? only;
  const paths = [
    ...(one ? [`:(top,literal)${one}`] : []),
    ...hide.flatMap((h) => {
      const r = below(top, h);
      return r ? [`:(top,exclude,literal)${r}`] : [];
    }),
  ];
  if (a.what === "diff") {
    const r = await gitPatch(cwd, { allowed, paths, staged: a.staged, max: MAX_DIFF });
    return r && { diff: r.patch, ...(r.truncated && { truncated: true }) };
  }
  const [st, ab, diff] = await Promise.all([gitStatus(cwd, { allowed }), gitAheadBehind(cwd, allowed), pinScope(() => gitDiff(cwd, { base: "head", allowed, paths }))]);
  if (!st || !diff) return null;
  const word = { A: "added", D: "deleted", M: "modified", R: "renamed" } as const;
  const files = diff.files.slice(0, MAX_FILES).map((f) => ({ path: f.path, status: f.untracked ? "untracked" : word[f.status] }));
  return { branch: st.branch, ahead: ab?.ahead ?? 0, behind: ab?.behind ?? 0, files, ...((diff.files.length > MAX_FILES || diff.truncated) && { truncated: true }) };
}
