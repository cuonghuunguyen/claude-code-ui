// Writes the social card docs/site/public/og.png (1200x630) over the home page screenshot: `npx tsx docs/site/scripts/gen-og.ts`,
// after `npm run docs:shots workspace`.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const file = (path: string) => fileURLToPath(new URL(`../public/${path}`, import.meta.url));
const data = (path: string, type: string) => `data:${type};base64,${readFileSync(file(path)).toString("base64")}`;

const html = `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; width: 1200px; height: 630px; overflow: hidden; background: #1f1e1d; color: #fff; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  div, h1, p, img { position: absolute; margin: 0; white-space: nowrap; }
  .logo { left: 64px; top: 64px; width: 56px; height: 56px; }
  .name { left: 136px; top: 74px; font-size: 30px; font-weight: 600; line-height: 36px; }
  h1 { left: 64px; top: 162px; font-size: 56px; font-weight: 700; line-height: 64px; }
  p { left: 64px; top: 308px; font-size: 26px; line-height: 37px; color: #d6d3d1; }
  .cmd { left: 64px; top: 420px; padding: 0 20px; border-radius: 10px; background: #2d2b29; color: #f4a98a; font: 24px/56px ui-monospace, Menlo, Consolas, monospace; }
  .shot { left: 610px; top: 80px; width: 922px; border-radius: 14px; }
</style>
<img class="logo" src="${data("icon.svg", "image/svg+xml")}">
<div class="name">claude-code-ui</div>
<h1>Claude Code<br>in your browser</h1>
<p>Run and steer many sessions from your<br>browser or phone. Local, no cloud.</p>
<div class="cmd">npx claude-code-ui</div>
<img class="shot" src="${data("screenshots/workspace-light.png", "image/png")}">`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(html, { waitUntil: "load" });
  await page.screenshot({ path: file("og.png") });
} finally {
  await browser.close();
}
