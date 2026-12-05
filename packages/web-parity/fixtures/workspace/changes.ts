// Workspace states: changes (git Uncommitted mode, commit box, conflict banner, rollback dialog, repository selector).
import { DEMO } from "../common.ts";
import { openPane, sceneMap, wsScene, type WsState } from "./base.ts";
import { settle, widenSteady } from "./graph-wide.ts";

const HEAD = "9f2c1ab4e07d3c5a8b61f0d2e4a79c3b5d8e1f06";
const DIFF = "claude-ui.diffMode";
const uncommitted = { [DIFF]: "uncommitted" };

const FILES = [
  { status: "M", path: "src/checkout/cart.ts", added: 9, removed: 2 },
  { status: "A", path: "src/checkout/coupons.ts", added: 24, removed: 0, untracked: true },
  { status: "M", path: "src/checkout/cart.test.ts", added: 6, removed: 0 },
  { status: "M", path: "src/components/Header.tsx", added: 3, removed: 1 },
  { status: "D", path: "src/pages/Legacy.tsx", added: 0, removed: 18 },
];
const diff = (files: unknown[], operation?: unknown) => ({ diff: { prefix: "", base: HEAD, files, ...(operation ? { operation } : {}) } });
const main = { path: DEMO, rel: "", kind: "main", branch: "feature/checkout" };
const repos = (list: unknown[]) => ({ "git.repos": { repos: list }, "git.operation": { operation: null } });

const prep = async (page: import("@playwright/test").Page) => {
  await page.getByTestId("commit-box").waitFor();
};

const withSettle = (s: WsState): WsState => ({ ...s, steps: async (page) => { await s.steps?.(page); await settle(page); } });
const RAW: WsState[] = [
  {
    name: "ws-changes-clean",
    scene: wsScene("changes", { replies: { ...repos([main]), "git.diff": diff([]) } }, uncommitted),
    steps: async (page) => { await openPane(page, "changes"); await widenSteady(page); await page.getByTestId("changes-empty").waitFor(); },
  },
  {
    name: "ws-changes-dirty",
    scene: wsScene("changes", { replies: { ...repos([main]), "git.diff": diff(FILES) } }, uncommitted),
    steps: async (page) => {
      await openPane(page, "changes"); await widenSteady(page); await prep(page);
      const checks = page.getByTestId("commit-check");
      await checks.nth(0).check();
      await checks.nth(2).check();
    },
  },
  {
    name: "ws-changes-commit",
    scene: wsScene("changes", { replies: { ...repos([main]), "git.diff": diff(FILES) } }, uncommitted),
    steps: async (page) => {
      await openPane(page, "changes"); await widenSteady(page); await prep(page);
      await page.getByTestId("commit-check-all").check();
      await page.getByTestId("commit-message").fill("Add coupon codes to the cart total");
    },
  },
  {
    name: "ws-changes-conflict",
    scene: wsScene("changes", {
      replies: {
        ...repos([main]),
        "git.diff": diff([{ status: "M", path: "src/checkout/cart.ts", added: 12, removed: 4 }, { status: "M", path: "src/checkout/coupons.ts", added: 8, removed: 2 }, { status: "M", path: "src/pages/Home.tsx", added: 2, removed: 0 }], { kind: "merge", conflicted: ["src/checkout/cart.ts", "src/checkout/coupons.ts"] }),
        "git.operation": { operation: { kind: "merge", conflicted: ["src/checkout/cart.ts", "src/checkout/coupons.ts"] } },
      },
    }, uncommitted),
    steps: async (page) => { await openPane(page, "changes"); await widenSteady(page); await page.getByTestId("conflict-banner").waitFor(); },
  },
  {
    name: "ws-changes-rollback",
    scene: wsScene("changes", {
      replies: {
        ...repos([main]), "git.diff": diff(FILES),
        "git.rollbackPreview": { preview: { token: "tok-demo", files: [{ path: "src/checkout/cart.ts", kind: "M" }, { path: "src/checkout/coupons.ts", kind: "A" }, { path: "src/pages/Legacy.tsx", kind: "D" }] } },
      },
    }, uncommitted),
    steps: async (page) => {
      await openPane(page, "changes"); await widenSteady(page); await prep(page);
      await page.getByTestId("commit-check-all").check();
      await page.getByTestId("rollback-button").click();
      await page.getByTestId("rollback-files").waitFor();
    },
  },
  {
    name: "ws-changes-repos",
    scene: wsScene("changes", {
      replies: {
        ...repos([main, { path: `${DEMO}/vendor/pay-sdk`, rel: "vendor/pay-sdk", kind: "submodule", parent: DEMO, branch: "main" }, { path: `${DEMO}/packages/ui-kit`, rel: "packages/ui-kit", kind: "nested", parent: DEMO, branch: "develop" }, { path: `${DEMO}/tools/seeder`, rel: "tools/seeder", kind: "nested", parent: DEMO, branch: "a4c91e2" }]),
        "git.diff": diff(FILES),
      },
    }, uncommitted),
    steps: async (page) => {
      await openPane(page, "changes"); await widenSteady(page); await prep(page);
      await page.getByTestId("repo-selector").first().click();
      await page.getByTestId("repo-tree").waitFor();
    },
  },
];
export const STATES: WsState[] = RAW.map(withSettle);
export const scenes = sceneMap(STATES);
