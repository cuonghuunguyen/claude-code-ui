// Writes the docs screenshots to docs/site/public/screenshots/: the real web app against a scripted fake daemon (docs/site/shots),
// captured with Playwright. `npm run docs:shots [scene...]`; with no argument every scene is captured.
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { SCENES as DOCS, TIKTOK } from "../../../docs/site/shots/index.ts";

// `--tiktok`: the TikTok video stills instead of the docs screenshots, written to $SHOTS_OUT (default .tiktok-assets/ at the repo root).
const tiktok = process.argv.includes("--tiktok");
const SCENES = tiktok ? TIKTOK : DOCS;
const out = tiktok ? `${process.env.SHOTS_OUT ?? fileURLToPath(new URL("../../../.tiktok-assets", import.meta.url))}/` : fileURLToPath(new URL("../public/screenshots/", import.meta.url));
// The page clock is fixed to the scenes' "now" (shots/demo.ts NOW), so relative times read the same on every run.
const NOW = new Date("2026-03-12T10:30:00Z");

const wanted = process.argv.slice(2).filter((a) => a !== "--tiktok");
const unknown = wanted.filter((n) => !SCENES[n]);
if (unknown.length) {
  console.error(`unknown scene ${unknown.join(", ")}; known: ${Object.keys(SCENES).join(", ")}`);
  process.exit(1);
}
const names = wanted.length ? wanted : Object.keys(SCENES);

mkdirSync(out, { recursive: true });
const server = await createServer({ configFile: fileURLToPath(new URL("./vite.config.ts", import.meta.url)), server: { port: 0, forwardConsole: false } });
await server.listen();
const base = server.resolvedUrls!.local[0]!;
const browser = await chromium.launch();
let failed = false;
try {
  for (const name of names) {
    const scene = SCENES[name]!;
    for (const theme of scene.themes ?? ["light"]) {
      const file = `${name}${theme === "dark" ? "-dark" : scene.namesLight ? "-light" : ""}.png`;
      const context = await browser.newContext({ viewport: scene.viewport ?? { width: 1440, height: 900 }, deviceScaleFactor: scene.scale ?? 1, colorScheme: theme, reducedMotion: "reduce" });
      // Key hints read the same on every machine: Ctrl, not the Mac signs.
      await context.addInitScript('Object.defineProperty(navigator, "platform", { get: () => "Linux x86_64" })');
      const page = await context.newPage();
      const problems: string[] = [];
      page.on("response", (r) => { if (r.status() === 404 && process.env.SHOTS_DEBUG) console.log("  404 " + r.url()); });
      page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
      page.on("console", (m) => {
        if (m.type() === "warning" && m.text().startsWith("[scene]")) console.log(`  ${name}: ${m.text()}`);
        else if (m.type() === "error") problems.push(`console error: ${m.text()}`);
        else if (process.env.SHOTS_DEBUG) console.log(`  ${name}: [${m.type()}] ${m.text()}`);
      });
      try {
        await page.clock.setFixedTime(NOW);
        await page.goto(`${base}scenes.html?scene=${name}&theme=${theme}`, { waitUntil: "commit" });
        await page.waitForSelector("body[data-scene-ready]", { timeout: 90_000 });
        await page.evaluate(() => document.fonts.ready);
        await page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}" });
        await scene.steps?.(page);
        await page.waitForTimeout(300);
        const clip = scene.clip;
        const target = typeof clip === "string" ? page.locator(clip) : page;
        await target.screenshot({ path: `${out}${file}`, ...(clip && typeof clip !== "string" && { clip }) });
        console.log(`${file}${problems.length ? `  (${problems.length} problem${problems.length > 1 ? "s" : ""})` : ""}`);
        for (const p of problems) console.log(`  ${name}: ${p}`);
      } catch (e) {
        failed = true;
        console.error(`${file}: ${(e as Error).message}`);
        for (const p of problems) console.error(`  ${name}: ${p}`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
