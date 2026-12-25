// What the Assistant's `git_status` and `git_diff` read (docs/spec.md "Assistant: observe"): this computer and, for the Hub, a Side.
import { realpathSync } from "node:fs";
import { sep } from "node:path";
import type { GitReadResult } from "@claude-ui/protocol";
import { WorktreeError, gitAheadBehind, gitDiff, gitPatch, gitStatus, gitTopOf, holdsPath, inRepository, pathsOf, pinScope, repoPath } from "./git.ts";

export const MAX_FILES = 300;
export const MAX_DIFF = 20_000;

/** A folder of a Project without access; `name` only when `projects_list` shows the Project. */
export type Denied = { path: string; name?: string; /** Its folder is a link to a Project with access. */ alias?: boolean };
export const refusal = (d: Denied) =>
  `This repository also holds ${d.name ? `the project ${d.name} (${d.path}), which you have no access to` : "a project you have no access to"}: ask the user for access to it, or use a project of another repository.`;

/** `p` below `dir`, "/" separated: "" is `dir` itself, undefined is outside. */
const below = (dir: string, p: string) => (p === dir ? "" : p.startsWith(dir.endsWith(sep) ? dir : dir + sep) ? p.slice(dir.length).split(sep).filter(Boolean).join("/") : undefined);

/** `p` as the disk spells it: a case-insensitive volume (macOS) finds `/app/SRC` for `/app/src`, and `realpathSync` keeps the asked spelling. */
const spelled = (p: string): string => {
  try {
    return realpathSync.native(p);
  } catch {
    throw new WorktreeError("bad_request", "The folder does not exist.");
  }
};

/**
 * The repository of `cwd`, limited to the Project folder `within`. Refused when `cwd` is outside `within` or a folder of `denied` (Projects without access) lies in the same repository:
 * git reads a whole repository, and no path filter follows every link, rename and spelling. null outside a work tree.
 */
export async function readGit(cwd: string, a: { what: "status" | "diff"; within: string; denied: readonly Denied[]; file?: string; staged?: boolean }, allowed: (p: string) => boolean): Promise<GitReadResult["read"]> {
  cwd = spelled(cwd);
  const root = spelled(a.within);
  // A link inside the Project may point out of it.
  if (below(root, cwd) === undefined) throw new WorktreeError("bad_request", "The folder is outside the project.");
  const hit = await inRepository(cwd, a.denied, allowed);
  if (hit) throw new WorktreeError("no_access", refusal(hit));
  // Another repository, inside a Project without access inside this one.
  for (const d of a.denied) if (!d.alias && (await pathsOf(d.path)).some((p) => holdsPath(root, p) && holdsPath(p, cwd))) throw new WorktreeError("no_access", refusal(d));
  const top = await gitTopOf(cwd);
  if (!top) return null;
  const only = below(top, root) || undefined; // undefined: the repository is inside the Project
  const file = a.file === undefined ? undefined : repoPath(a.file);
  // Positive pathspecs add up: a file outside the Project folder must not be added next to it.
  if (file !== undefined && only && file !== only && !file.startsWith(`${only}/`)) throw new WorktreeError("bad_request", "The file is outside the project folder.");
  const one = file ?? only;
  const paths = one ? [`:(top,literal)${one}`] : [];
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
