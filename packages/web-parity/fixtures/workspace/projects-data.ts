// Private data of projects.ts: the session list reply with sides, the folder listing and worktree facts (invented demo data).
import type { Worktree, SideInfo, WorktreeStatusResult } from "@claude-ui/protocol";
import { DEMO, DEMO_API, MODES, NOW, MIN } from "../common.ts";
import { demoSessions } from "./base.ts";

const HOME = "/home/demo";
const FOLDERS = ["demo-shop", "demo-api", "demo-docs", "demo-mobile", "notes"];

/** `fs.list`: no path = the roots (the home folder's children); a project folder lists a few subfolders. */
export function folders(req: { path?: unknown }): { entries: { name: string; path: string; isDir: boolean }[] } {
  const path = typeof req.path === "string" && req.path ? req.path : HOME;
  const names = path === HOME ? FOLDERS : ["src", "docs", "scripts"];
  return { entries: names.map((n) => ({ name: n, path: `${path}/${n}`, isDir: true })) };
}

export const local: SideInfo = { id: "local", label: "This machine", state: "ready" };

/** `session.list` with the sides/docker/ssh fields the open-project dialog reads. */
export function listReply(extra: { sides?: SideInfo[]; docker?: "ok" | "down" | "empty"; ssh?: true; worktrees?: Record<string, Worktree[]> } = {}) {
  return () => ({ sessions: demoSessions().map((s) => s.info), projects: [DEMO, DEMO_API], recentProjects: [], permissionModes: [...MODES], ...extra });
}

const WT = `${HOME}/demo-shop-worktrees`;
export const WORKTREES: Record<string, Worktree[]> = {
  [DEMO]: [
    { path: DEMO, branch: "main", main: true },
    { path: `${WT}/coupon-codes`, branch: "feature/coupon-codes", main: false },
    { path: `${WT}/cart-badge`, branch: "fix/cart-badge", main: false },
    { path: `${WT}/old-checkout`, branch: "spike/old-checkout", main: false },
    { path: `${WT}/product-page`, branch: "feature/product-page", main: false },
  ],
};

const status = (over: Partial<WorktreeStatusResult>): WorktreeStatusResult => ({ checkedAt: NOW - MIN, uncommitted: 0, untracked: 0, commits: 0, ahead: 0, branch: "", branchMerged: true, running: 0, safety: "safe", ...over });
export const STATUS: Record<string, WorktreeStatusResult> = {
  [`${WT}/coupon-codes`]: status({ branch: "feature/coupon-codes", uncommitted: 3, untracked: 1, ahead: 2, commits: 2, branchMerged: false, safety: "has_work" }),
  [`${WT}/cart-badge`]: status({ branch: "fix/cart-badge", createdBranch: true }),
  [`${WT}/old-checkout`]: status({ branch: "spike/old-checkout", mergedInto: "origin/main" }),
  [`${WT}/product-page`]: status({ branch: "feature/product-page", running: 1, safety: "blocked", blocked: "sessions_running" }),
};
