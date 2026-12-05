// Workspace states: find in files (results, replace preview).
import type { FsGrepResult, FsReplaceResult } from "@claude-ui/protocol";
import type { Page } from "@playwright/test";
import { openPane, sceneMap, wsScene, type WsState } from "./base.ts";
import { listWithExtras, MAIN_REPO, readFile } from "./filetab-util.ts";

const L = (n: number, text: string, find?: string) => {
  const i = find ? text.indexOf(find) : -1;
  return { n, text, ...(i >= 0 && find ? { ranges: [[i, i + find.length]] as [number, number][] } : {}) };
};

const grep: FsGrepResult = {
  files: [
    { path: "src/checkout/cart.ts", lines: [L(1, "export function cartTotal(items: CartItem[], discount = 0) {", "cartTotal"), L(2, "  const sum = items.reduce((total, i) => total + i.price * i.qty, 0);"), L(3, "  return Math.max(0, sum - discount);")] },
    { path: "src/checkout/cart.test.ts", lines: [L(1, "import { cartTotal } from './cart';", "cartTotal"), L(4, "  expect(cartTotal([{ price: 5, qty: 2 }])).toBe(10);", "cartTotal"), L(8, "  expect(cartTotal([{ price: 5, qty: 1 }], 9)).toBe(0);", "cartTotal")] },
    { path: "src/components/Header.tsx", lines: [L(6, "  const total = cartTotal(cart.items);", "cartTotal")] },
  ],
  matches: 5,
  ms: 12,
  includeIgnored: false,
  git: true,
};
// Normalise: only the match lines count.
grep.matches = grep.files.reduce((n, f) => n + f.lines.filter((l) => l.ranges).length, 0);

const dry: FsReplaceResult = {
  files: [
    { path: "src/checkout/cart.ts", mtime: 1, size: 200, lines: [{ n: 1, after: "export function orderTotal(items: CartItem[], discount = 0) {", ranges: [[16, 26]] }] },
    { path: "src/checkout/cart.test.ts", mtime: 1, size: 300, lines: [{ n: 1, after: "import { orderTotal } from './cart';", ranges: [[9, 19]] }, { n: 4, after: "  expect(orderTotal([{ price: 5, qty: 2 }])).toBe(10);", ranges: [[9, 19]] }, { n: 8, after: "  expect(orderTotal([{ price: 5, qty: 1 }], 9)).toBe(0);", ranges: [[9, 19]] }] },
    { path: "src/components/Header.tsx", mtime: 1, size: 150, lines: [{ n: 6, after: "  const total = orderTotal(cart.items);", ranges: [[16, 26]] }] },
  ],
  changedFiles: 3,
  changedLines: 5,
};

const replies = {
  "fs.list": (req: { path?: unknown }) => listWithExtras(String(req.path)),
  "fs.read": readFile,
  "git.repos": MAIN_REPO,
  "fs.grep": grep,
  "fs.replace": dry,
};

async function search(page: Page): Promise<void> {
  await openPane(page, "files");
  await page.keyboard.press("ControlOrMeta+Shift+F");
  await page.getByTestId("find-query").fill("cartTotal");
  await page.getByTestId("find-file").first().waitFor();
  await page.getByTestId("find-status").waitFor();
}

export const STATES: WsState[] = [
  { name: "ws-find-results", scene: wsScene("files", { replies }), steps: search },
  {
    name: "ws-find-replace",
    scene: wsScene("files", { replies }),
    steps: async (page) => {
      await search(page);
      await page.getByTestId("find-replace-toggle").click();
      await page.getByTestId("find-replace").fill("orderTotal");
      await page.getByTestId("find-after").first().waitFor();
    },
  },
];
export const scenes = sceneMap(STATES);
