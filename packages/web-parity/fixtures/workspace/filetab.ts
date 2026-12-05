// Workspace states: file tab (TS, markdown preview, image, notice, blame).
import { openPane, sceneMap, widenSide, wsScene, type WsState } from "./base.ts";
import { PNG_A } from "./filetab-png.ts";
import { listWithExtras, MAIN_REPO, openFromTree, readFile } from "./filetab-util.ts";
import { DEMO, NOW } from "../common.ts";

const common = { "fs.list": (req: { path?: unknown }) => listWithExtras(String(req.path)), "fs.read": readFile, "git.repos": MAIN_REPO };
const open = (path: string) => async (page: import("@playwright/test").Page) => {
  await openPane(page, "files");
  await widenSide(page);
  await openFromTree(page, path);
};

const blame = {
  blame: {
    commits: {
      "9f2c1ab0000000000000000000000000000000aa": { author: "Alice Example", time: Math.floor(NOW / 1000) - 40 * 86400, summary: "Add cart total" },
      "3b7d4e10000000000000000000000000000000bb": { author: "Bob Example", time: Math.floor(NOW / 1000) - 6 * 86400, summary: "Support discounts" },
    },
    lines: ["9f2c1ab0000000000000000000000000000000aa", "3b7d4e10000000000000000000000000000000bb", "3b7d4e10000000000000000000000000000000bb", "9f2c1ab0000000000000000000000000000000aa"],
  },
};

export const STATES: WsState[] = [
  { name: "ws-file-ts", scene: wsScene("files", { replies: common }), steps: open("src/checkout/cart.ts") },
  {
    name: "ws-file-markdown",
    scene: wsScene("files", { replies: common }, { "claude-ui.mdView": "preview" }),
    steps: async (page) => {
      await open("README.md")(page);
      await page.getByTestId("md-view-preview").click();
      await page.getByTestId("md-preview").waitFor();
    },
  },
  {
    name: "ws-file-image",
    scene: wsScene("files", { replies: { ...common, "fs.media": { url: PNG_A, mime: "image/png", size: 412, mtime: NOW } } }),
    steps: async (page) => {
      await open("public/hero.png")(page);
      await page.getByTestId("media-image").waitFor();
      await page.waitForFunction(() => (document.querySelector('[data-testid="media-image"]') as HTMLImageElement | null)?.complete === true);
    },
  },
  {
    name: "ws-file-notice",
    scene: wsScene("files", { replies: common }),
    steps: async (page) => {
      await open("public/inter.woff2")(page);
      await page.getByTestId("file-notice").waitFor();
    },
  },
  {
    name: "ws-file-blame",
    desktopOnly: true,
    scene: wsScene("files", { replies: { ...common, "git.blame": blame } }),
    steps: async (page) => {
      await open("src/checkout/cart.ts")(page);
      await page.getByTestId("editor-annotate").click();
      await page.locator(".cm-blame").first().waitFor();
    },
  },
];
export const scenes = sceneMap(STATES);
void DEMO;
