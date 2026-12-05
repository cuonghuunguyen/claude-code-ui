// Workspace states: viewer dialog (file), diffs (split, unified, image) and the local-history timeline.
import type { GitLogResult, HistoryListResult } from "@claude-ui/protocol";
import type { Page } from "@playwright/test";
import { assistantText, DEMO, MIN, NOW, session, toolCall, toolResult, userText } from "../common.ts";
import { ID, openPane, sceneMap, widenSide, wsScene, type WsState } from "./base.ts";
import { PNG_A, PNG_B } from "./filetab-png.ts";
import { listWithExtras, MAIN_REPO, openFromTree, readFile } from "./filetab-util.ts";

const CART = `${DEMO}/src/checkout/cart.ts`;
const sessions = () => [
  session(ID, { title: "Add coupon codes at checkout", lastActivity: NOW - 4 * MIN }, [
    userText("u1", "Let the cart total take a discount."),
    toolCall("t1", "Read", { file_path: CART }),
    toolResult("t1", "export function cartTotal(items: CartItem[]) {}"),
    toolCall("t2", "Edit", {
      file_path: CART,
      old_string: "export function cartTotal(items: CartItem[]) {\n  return items.reduce((sum, i) => sum + i.price * i.qty, 0);\n}",
      new_string: "export function cartTotal(items: CartItem[], discount = 0) {\n  const sum = items.reduce((total, i) => total + i.price * i.qty, 0);\n  return Math.max(0, sum - discount);\n}",
    }),
    toolResult("t2", "The file has been updated."),
    assistantText("a1", "`cartTotal` now takes an optional `discount` and never returns less than zero."),
  ]),
];

const common = { "fs.list": (req: { path?: unknown }) => listWithExtras(String(req.path)), "fs.read": readFile, "git.repos": MAIN_REPO };
const chat = (storage: Record<string, string> = {}) => wsScene("files", { sessions: sessions(), replies: common }, storage);

/** Opens the n-th card viewer button of the chat (0: Read, 1: Edit). */
const openCard = (n: number) => async (page: Page) => {
  await page.getByTestId("viewer-open").nth(n).click({ force: true });
};
/** The diff web component has drawn and its highlighting settled: its markup stops changing for 3 polls of 150 ms. */
const diffDrawn = (page: Page) =>
  page.waitForFunction(() => {
    const w = window as unknown as { __diffLen?: number; __diffSame?: number };
    const el = document.querySelector('[data-testid="viewer-dialog"] diffs-container');
    const len = (el?.shadowRoot?.innerHTML.length ?? 0) + (el?.innerHTML.length ?? 0);
    w.__diffSame = len > 500 && len === w.__diffLen ? (w.__diffSame ?? 0) + 1 : 0;
    w.__diffLen = len;
    return w.__diffSame >= 3;
  }, undefined, { polling: 150 });

const day = 86_400_000;
const history: HistoryListResult = {
  entries: [
    { id: "h3", time: NOW - 12 * MIN, reason: "agent", size: 240 },
    { id: "h2", time: NOW - 3 * 60 * MIN, reason: "named", label: "Before discounts", size: 180 },
    { id: "h1", time: NOW - 2 * day, reason: "save", size: 150 },
  ],
};
const log: GitLogResult = {
  log: {
    more: false,
    commits: [
      { hash: "3b7d4e10000000000000000000000000000000bb", parents: ["9f2c1ab0000000000000000000000000000000aa"], author: "Alice Example", email: "alice@example.com", time: Math.floor((NOW - 6 * day) / 1000), subject: "Support discounts", refs: [] },
      { hash: "9f2c1ab0000000000000000000000000000000aa", parents: [], author: "Bob Example", email: "bob@example.com", time: Math.floor((NOW - 40 * day) / 1000), subject: "Add cart total", refs: [] },
    ],
  },
};

const heroDiff = { diff: { prefix: "", base: "9f2c1ab", files: [{ status: "M", path: "public/hero.png", added: undefined, removed: undefined }] } };

export const STATES: WsState[] = [
  {
    name: "ws-viewer-dialog",
    scene: chat(),
    steps: async (page) => {
      await openCard(0)(page);
      await page.getByRole("dialog").getByTestId("code-editor").waitFor();
    },
  },
  {
    name: "ws-diff-split",
    desktopOnly: true,
    scene: chat({ "claude-ui.diffStyle": "split" }),
    steps: async (page) => {
      await openCard(1)(page);
      await page.getByTestId("viewer-dialog").getByRole("button", { name: "Split" }).waitFor();
      await diffDrawn(page);
    },
  },
  {
    name: "ws-diff-unified",
    scene: chat({ "claude-ui.diffStyle": "unified" }),
    steps: async (page) => {
      await openCard(1)(page);
      await diffDrawn(page);
    },
  },
  {
    name: "ws-diff-image",
    scene: wsScene(
      "changes",
      {
        replies: {
          ...common,
          "git.diff": heroDiff,
          "fs.media": (req: { hash?: unknown }) => ({ url: req.hash ? PNG_A : PNG_B, mime: "image/png", size: 412, mtime: NOW }),
        },
      },
      { "claude-ui.diffMode": "uncommitted" },
    ),
    steps: async (page) => {
      await openPane(page, "changes");
      await widenSide(page);
      await page.getByTestId("changed-file").first().click();
      await page.getByTestId("image-diff").waitFor();
      // Both captions show the dimensions once their image loaded.
      await page.waitForFunction(() => {
        const info = [...document.querySelectorAll('[data-testid="image-info"]')];
        return info.length === 2 && info.every((e) => e.textContent?.includes("96×56"));
      });
    },
  },
  {
    name: "ws-timeline",
    scene: wsScene("files", { replies: { ...common, "history.list": history, "git.log": log } }),
    steps: async (page) => {
      await openPane(page, "files");
      await widenSide(page);
      await openFromTree(page, "src/checkout/cart.ts");
      // Phone: the timeline sits in the tree drawer; open it.
      if ((page.viewportSize()?.width ?? 1440) < 640) await page.getByTestId("toggle-tree").click();
      const toggle = page.locator('[data-testid="toggle-timeline"]:visible').first();
      if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
      await page.locator('[data-testid="timeline-row"]:visible').first().waitFor();
    },
  },
];
export const scenes = sceneMap(STATES);
