// The Graph pane: branches, a merge, a remote branch and a tag.
import type { GitLogResult, GitRefsResult } from "@claude-ui/protocol";
import type { Scene } from "../scene.ts";
import { MIN, NOW } from "../demo.ts";
import { base, widen } from "./workspace.ts";

const DAY = 24 * 60 * MIN;
const commit = (hash: string, parents: string[], subject: string, ago: number, refs: string[] = []) => ({ hash: hash.padEnd(40, "0"), parents: parents.map((p) => p.padEnd(40, "0")), author: "Demo User", email: "demo@example.com", time: Math.floor((NOW - ago) / 1000), subject, refs });
const commits = [
  commit("9f2c1ab", ["7b1e004"], "Add coupon type and helper", 30 * MIN, ["HEAD", "refs/heads/feature/checkout"]),
  commit("7b1e004", ["c44d9e1"], "Let the cart total take a discount", 3 * 60 * MIN, ["refs/remotes/origin/feature/checkout"]),
  commit("e81a5f2", ["c44d9e1", "a0d37c9"], "Merge branch 'fix/cart-badge'", DAY, ["refs/heads/main", "refs/remotes/origin/main"]),
  commit("a0d37c9", ["c44d9e1"], "Read the badge count from the stored cart", DAY + 60 * MIN, ["refs/heads/fix/cart-badge"]),
  commit("c44d9e1", ["5ac8b20"], "Add shipping form", 2 * DAY, ["refs/tags/v1.4.0"]),
  commit("5ac8b20", ["2d90f66"], "Add product page", 4 * DAY),
  commit("2d90f66", ["81bbe43"], "Add cart tests", 6 * DAY),
  commit("81bbe43", ["f3027a8"], "Add cart total", 8 * DAY),
  commit("f3027a8", [], "Initial commit", 10 * DAY),
];

export const scene: Scene = {
  ...base,
  storage: { ...base.storage, "claude-ui.paneTabs": JSON.stringify({ side: "graph" }) },
  replies: {
    "git.log": {
      log: { commits, more: false, head: "refs/heads/feature/checkout", refs: "demo", branches: ["refs/heads/feature/checkout", "refs/heads/main", "refs/heads/fix/cart-badge", "refs/remotes/origin/main", "refs/remotes/origin/feature/checkout"] },
    } satisfies GitLogResult,
    "git.refs": { refs: "demo" } satisfies GitRefsResult,
  },
  steps: async (page) => {
    await widen(page, 8);
    await page.getByTestId("graph-panel").getByText(/^HEAD/).first().click();
    await page.getByRole("option", { name: "All branches" }).or(page.getByRole("menuitemradio", { name: "All branches" })).first().click();
    await page.getByText("Initial commit").waitFor();
    await page.waitForTimeout(500);
  },
};
