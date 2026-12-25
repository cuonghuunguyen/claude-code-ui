// What the Assistant's `git_status` and `git_diff` read (docs/spec.md "Assistant: observe"): this computer and, for the Hub, a Side.
import { sep } from "node:path";
import type { GitReadResult } from "@claude-ui/protocol";
import { WorktreeError, gitAheadBehind, gitDiff, gitPatch, gitStatus, gitTopOf, pinScope, repoPath } from "./git.ts";

export const MAX_FILES = 300;
export const MAX_DIFF = 20_000;

/** `p` below `dir`, "/" separated: "" is `dir` itself, undefined is outside. */
export const below = (dir: string, p: string) => (p === dir ? "" : p.startsWith(dir.endsWith(sep) ? dir : dir + sep) ? p.slice(dir.length).split(sep).filter(Boolean).join("/") : undefined);

/**
 * The repository of `cwd`, limited to the Project folder `within` and without the folders in `hide` (Projects without access).
 * Paths are canonical. null outside a work tree.
 */
export async function readGit(cwd: string, a: { what: "status" | "diff"; within: string; hide: readonly string[]; file?: string; staged?: boolean }, allowed: (p: string) => boolean): Promise<GitReadResult["read"]> {
  const top = await gitTopOf(cwd);
  if (!top) return null;
  const only = below(top, a.within) || undefined; // undefined: the repository is inside the Project
  const file = a.file === undefined ? undefined : repoPath(a.file);
  // Positive pathspecs add up: a file outside the Project folder must not be added next to it.
  if (file !== undefined && only && file !== only && !file.startsWith(`${only}/`)) throw new WorktreeError("bad_request", "The file is outside the project folder.");
  const one = file ?? only;
  const paths = [
    ...(one ? [`:(top,literal)${one}`] : []),
    ...a.hide.flatMap((h) => {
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
