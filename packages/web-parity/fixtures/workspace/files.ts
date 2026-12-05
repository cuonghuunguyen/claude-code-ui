// Workspace states: files (tree).
import type { Page } from "@playwright/test";
import { DEMO, listDir } from "../../../../docs/site/shots/demo.ts";
import { openPane, sceneMap, widenSide, wsScene, type WsState } from "./base.ts";

// The git marks arrive on a 300 ms timer after the tree shows and add an sr-only ", contains changes" / ", modified" suffix to the row names.
// Wait for them first so every step meets the settled names, and match the name with or without that suffix (and the aria-hidden M/U badge text that precedes it).
const open = async (page: Page) => {
  await openPane(page, "files");
  await widenSide(page);
  await page.getByRole("treeitem").filter({ hasText: /contains changes/ }).first().waitFor();
};
const row = (page: Page, name: string) => page.getByRole("treeitem").filter({ hasText: new RegExp(`^${name.replace(/\./g, "\\.")}[MU]?(, .*)?$`) }).first();
const expand = async (page: Page) => {
  await open(page);
  await row(page, "src").click();
  await row(page, "checkout").click();
  await row(page, "cart.ts").waitFor();
};

// Git marks come from the default git.diff reply of the docs scenes: cart.ts and cart.test.ts modified, coupons.ts untracked.
export const STATES: WsState[] = [
  { name: "ws-tree-collapsed", scene: wsScene("files"), steps: open },
  { name: "ws-tree-expanded", scene: wsScene("files"), steps: expand },
  {
    name: "ws-tree-menu",
    scene: wsScene("files"),
    steps: async (page) => {
      await expand(page);
      await row(page, "cart.ts").click({ button: "right" });
      await page.getByTestId("tree-menu").waitFor();
    },
  },
  {
    // Copy cart.ts, paste into src/pages, which already holds a cart.ts (Paste is on folder rows and the root only): the name is taken, so the clash dialog asks.
    name: "ws-tree-paste-clash",
    scene: wsScene("files", { replies: { "fs.list": (req: { path?: unknown }) => { const l = listDir(String(req.path)); return String(req.path).endsWith("/src/pages") ? { entries: [...l.entries, { name: "cart.ts", path: `${DEMO}/src/pages/cart.ts`, isDir: false }] } : l; }, "fs.walk": { entries: [{ rel: "cart.ts", kind: "file", size: 214, mode: 0o644 }] } } }),
    steps: async (page) => {
      await expand(page);
      await row(page, "cart.ts").click({ button: "right" });
      await page.getByTestId("tree-menu-copy").click();
      await page.getByTestId("tree-menu").waitFor({ state: "detached" });
      await row(page, "pages").click({ button: "right" });
      await page.getByTestId("tree-menu").waitFor();
      await page.getByTestId("tree-menu-paste").click();
      await page.getByTestId("paste-clash-dialog").waitFor();
    },
  },
];
export const scenes = sceneMap(STATES);
