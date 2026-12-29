// The Clean up dialog of a project: worktrees with their safety badges.
import type { Worktree, WorktreeCachedResult, WorktreeStatusResult } from "@claude-ui/protocol";
import type { Scene } from "../scene.ts";
import { DEMO, MIN, NOW } from "../demo.ts";
import { base } from "./workspace.ts";

const tree = (branch: string): Worktree => ({ path: `${DEMO}/.claude/worktrees/${branch.replace("/", "-")}`, branch, main: false });
const trees = [tree("feature/wishlist"), tree("fix/price-rounding"), tree("spike/search")];
const status = (over: Partial<WorktreeStatusResult> & { branch: string }): WorktreeStatusResult => ({ checkedAt: NOW, uncommitted: 0, untracked: 0, commits: 0, ahead: 0, branchMerged: true, headTime: NOW - 3 * 24 * 60 * MIN, running: 0, safety: "safe", ...over });
const STATUS: Record<string, WorktreeStatusResult> = {
  [trees[0]!.path]: status({ branch: "feature/wishlist", createdBranch: true }),
  [trees[1]!.path]: status({ branch: "fix/price-rounding", createdBranch: true, headTime: NOW - 9 * 24 * 60 * MIN }),
  [trees[2]!.path]: status({ branch: "spike/search", safety: "has_work", uncommitted: 3, ahead: 2, commits: 2, branchMerged: false, headTime: NOW - 20 * 60 * MIN }),
};

export const scene: Scene = {
  ...base,
  worktrees: { ...base.worktrees, [DEMO]: [{ path: DEMO, branch: "main", main: true }, ...trees] },
  replies: {
    "worktree.status": (req: { path?: unknown }) => STATUS[String(req.path)],
    "worktree.cached": { statuses: {} } satisfies WorktreeCachedResult,
    "git.fetch": {},
  },
  steps: async (page) => {
    await page.locator(`[data-testid="session-group"][data-cwd="${DEMO}"] [data-testid="group-toggle"]`).click({ button: "right" });
    await page.getByRole("menuitem", { name: /Clean up/ }).click();
    await page.getByText("spike/search").last().waitFor();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.waitForTimeout(800);
  },
};
