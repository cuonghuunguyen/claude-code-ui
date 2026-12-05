// Shared by the filetab/find/viewer states: demo repo replies, extra demo files, a helper that opens a file from the tree.
import type { Page } from "@playwright/test";
import { DEMO, NOW } from "../common.ts";
import { fileAfter, listDir } from "../../../../docs/site/shots/demo.ts";

export const MAIN_REPO = { repos: [{ path: DEMO, rel: "", kind: "main", branch: "feature/checkout" }] };

export const README = [
  "# demo-shop",
  "",
  "A small storefront used to try the checkout flow.",
  "",
  "## Getting started",
  "",
  "1. Install the dependencies with `npm install`.",
  "2. Start the dev server with `npm run dev`.",
  "3. Open `http://localhost:5173`.",
  "",
  "## Checkout",
  "",
  "- `cartTotal` sums the items and takes an optional discount.",
  "- `applyCoupon` reduces the total by a coupon percent.",
  "- Shipping costs are added after the discount.",
  "",
  "| Script | What it does |",
  "| --- | --- |",
  "| `npm run dev` | Start the dev server |",
  "| `npm test` | Run the unit tests |",
  "",
  "> Coupons expire at the end of the day they name.",
  "",
].join("\n");

/** Extra files under public/ and src/checkout/, over the default demo tree. */
const EXTRA: Record<string, string[]> = { public: ["favicon.svg", "hero.png", "inter.woff2", "export.dat"] };

export function listWithExtras(path: string): { entries: { name: string; path: string; isDir: boolean }[] } {
  const base = listDir(path);
  const dir = Object.keys(EXTRA).find((d) => path === `${DEMO}/${d}`);
  if (!dir) return base;
  return { entries: EXTRA[dir]!.map((n) => ({ name: n, path: `${DEMO}/${dir}/${n}`, isDir: false })) };
}

export const fail = (code: string, message: string, size?: number) => Object.assign(new Error(message), { code, ...(size === undefined ? {} : { size }) });

/** fs.read: README, a binary and a large file by name, else the demo sources. */
export function readFile(req: { path?: unknown }): unknown {
  const p = String(req.path);
  if (p.endsWith("/README.md")) return { content: README, mtime: NOW };
  if (p.endsWith("/inter.woff2")) throw fail("binary", "binary", 48210);
  if (p.endsWith("/export.dat")) throw fail("too_large", "too_large", 5_242_880);
  return fileAfter(p);
}

/** Opens `src/checkout/cart.ts`-style paths from the tree: expands each folder, then clicks the file (a preview tab). */
export async function openFromTree(page: Page, path: string): Promise<void> {
  const parts = path.split("/");
  const tree = page.getByTestId("file-tree").or(page.getByTestId("file-tree-drawer")).first();
  for (const dir of parts.slice(0, -1)) {
    const row = tree.getByText(dir, { exact: true }).first();
    await row.click();
  }
  await tree.getByText(parts.at(-1)!, { exact: true }).first().click();
  // Git marks of the tree arrive asynchronously (no selector to wait on).
  await page.waitForTimeout(400);
}
