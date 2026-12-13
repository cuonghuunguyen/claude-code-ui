// Pure helpers of the Graph's branch and commit menus (git-branch-menu.tsx, git-branch-menu.svelte): no UI framework.
import type { GitBranchInfo } from "@claude-ui/protocol";
import { t } from "./i18n.ts";

/** Translator: the module's `t`, or a reactive one passed by a Svelte component. */
type Tr = typeof t;

export type Kind = "push" | "force" | "pull" | "merge" | "rebase";

export { command, ofRepo } from "./git-branch-menu-text.ts";
export const name = (ref: string) => ref.replace(/^refs\/(heads|remotes)\//, "");
export const base = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
/** Where the branch is checked out, as a short note (absent: in the session's worktree). */
export const note = (i: GitBranchInfo, tr: Tr = t) => (i.checkedOut === "here" ? undefined : i.checkedOut ? tr("sidebar.git.checkedOutIn", { name: base(i.checkedOut) }) : tr("sidebar.git.notCheckedOut"));
export const ownerSentence = (i: GitBranchInfo, tr: Tr = t) => (i.checkedOut === "here" ? "" : ` ${i.checkedOut ? tr("sidebar.git.ownerIn", { name: base(i.checkedOut) }) : tr("sidebar.git.ownerNone")}`);
export const short7 = (h?: string) => (h ?? "").slice(0, 7);
export const commits = (count: number, tr: Tr = t) => tr("sidebar.git.commits", { count });

export type Target = { ref?: string; tag?: string; hash?: string };
export const isBranch = (r: string) => r.startsWith("refs/heads/") || (r.startsWith("refs/remotes/") && !r.endsWith("/HEAD"));
/** What a press landed on: a branch or tag chip (`data-ref`), else the commit row (`data-hash`). `hash` "" = a press on no row. */
export const targetOf = (el: Element): Target => {
  const ref = el.closest<HTMLElement>("[data-ref]")?.dataset.ref;
  return { ref: ref && isBranch(ref) ? ref : undefined, tag: ref?.startsWith("refs/tags/") ? ref : undefined, hash: el.closest<HTMLElement>("[data-hash]")?.dataset.hash };
};
