// Workspace states: graph (commit graph, branch popup and menu, commit menu, stash list, tag and reword dialogs, operation result).
import type { Page } from "@playwright/test";
import { settle, widenSteady } from "./graph-wide.ts";
import { openPane, sceneMap, wsScene, type WsState } from "./base.ts";
import { BRANCH_INFO, C, commitMenu, COMMITS, GRAPH_REPLIES } from "./graph-data.ts";

const scene = (replies: Record<string, unknown> = {}) => wsScene("graph", { replies: { ...GRAPH_REPLIES, ...replies } });
const open = async (page: Page) => {
  await openPane(page, "graph");
  await widenSteady(page);
  await page.getByTestId("commit-row").first().waitFor();
};
const rightClick = (page: Page, hash: string) => page.locator(`[data-testid="commit-row"][data-hash="${hash}"] span.flex-1`).first().click({ button: "right" });

const withSettle = (s: WsState): WsState => ({ ...s, steps: async (page) => { await s.steps?.(page); await settle(page); } });
const RAW: WsState[] = [
  { name: "ws-graph-tab", scene: scene(), steps: open },
  {
    name: "ws-graph-branch-popup",
    scene: scene(),
    steps: async (page) => { await open(page); await page.getByTestId("graph-filter-branch").click(); await page.getByTestId("branch-popup").waitFor(); await page.getByTestId("branch-popup-row").first().waitFor(); },
  },
  {
    name: "ws-graph-branch-menu",
    scene: scene({ "git.branch": { branch: BRANCH_INFO } }),
    steps: async (page) => {
      await open(page);
      await page.locator(`[data-testid="commit-ref"][data-ref="refs/heads/main"]`).first().click({ button: "right" });
      await page.getByTestId("branch-menu").waitFor();
      await page.getByTestId("branch-checkout").waitFor();
    },
  },
  {
    name: "ws-graph-commit-menu",
    scene: scene({ "git.commitMenu": (req: { hash?: unknown }) => ({ commitMenu: commitMenu(String(req.hash), req.hash === C.c1) }) }),
    steps: async (page) => { await open(page); await rightClick(page, C.c5); await page.getByTestId("commit-reset").waitFor(); await page.getByTestId("commit-menu-head").waitFor(); },
  },
  {
    name: "ws-graph-stash",
    scene: scene({ "git.stashList": { stashes: [{ index: 0, hash: C.c7, message: "On feature/checkout: coupon form wip", time: Math.floor(Date.parse("2026-03-12T10:30:00Z") / 1000) - 7200 }, { index: 1, hash: C.c8, message: "On main: shipping estimate experiment", time: Math.floor(Date.parse("2026-03-12T10:30:00Z") / 1000) - 90000 }] } }),
    steps: async (page) => { await open(page); await page.getByTestId("graph-stashes").click(); await page.getByTestId("stash-row").first().waitFor(); },
  },
  {
    name: "ws-graph-tag",
    scene: scene({ "git.commitMenu": (req: { hash?: unknown }) => ({ commitMenu: commitMenu(String(req.hash), false) }), "git.tagSigning": { signing: { gpgSign: false, format: "openpgp" } } }),
    steps: async (page) => {
      await open(page); await rightClick(page, C.c5); await page.getByTestId("tag-new").click();
      const name = page.getByTestId("git-new-tag-name"); await name.waitFor(); await name.fill("v1.5.0-rc1");
      await page.getByTestId("git-new-tag-message").fill("Release candidate with coupon codes");
    },
  },
  {
    name: "ws-graph-reword",
    scene: scene({
      "git.commitMenu": (req: { hash?: unknown }) => ({ commitMenu: commitMenu(String(req.hash), true) }),
      "git.commit": (req: { hash?: unknown }) => { const c = COMMITS.find((x) => x.hash === req.hash) ?? COMMITS[0]!; return { commit: { ...c, message: `${c.subject}\n\nThe coupon field sits under the order total.`, committer: c.author, committerTime: c.time, files: [{ status: "M", path: "src/checkout/cart.ts", added: 9, removed: 2 }] } }; },
    }),
    steps: async (page) => {
      await open(page); await rightClick(page, C.c1); await page.getByTestId("commit-reword").click();
      const m = page.getByTestId("git-reword-message"); await m.waitFor();
      await page.waitForFunction(() => (document.querySelector('[data-testid="git-reword-message"]') as HTMLTextAreaElement | null)?.value.length);
      await m.fill("Show the coupon field in the cart summary");
    },
  },
  {
    name: "ws-graph-op-result",
    scene: scene({ "git.fetch": { remote: { output: "From example.com:demo/demo-shop\n * [new branch]      fix/coupon-rounding -> origin/fix/coupon-rounding\n   6c28e43..5b17d32  main -> origin/main", refs: "demo-refs-2" } } }),
    steps: async (page) => { await open(page); await page.getByTestId("graph-fetch").click(); await page.getByTestId("graph-remote-result").waitFor(); },
  },
];
export const STATES: WsState[] = RAW.map(withSettle);
export const scenes = sceneMap(STATES);
