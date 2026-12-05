// shoot(): one scene, one theme, one viewport, deterministic. Project `react` writes the baseline, project `svelte` compares against it.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { expect, type Page, type TestInfo } from "@playwright/test";
import { NOW } from "../fixtures/common.ts";
import { DEFAULT_MAX_DIFF_PIXEL_RATIO, thresholdFor } from "./thresholds.ts";

export const VIEWPORTS = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } } as const;
export type ViewportName = keyof typeof VIEWPORTS;

export type ShootOptions = {
  theme?: "light" | "dark";
  viewport?: ViewportName;
  /** Extra CSS selectors to mask (on top of thresholds.ts). */
  mask?: string[];
  /** Key into thresholds.ts; default: PNG name, then scene name. */
  thresholdKey?: string;
  /** Skip the no-`[data-stub]` and no-`[data-loading]` check (smoke on an unfinished Svelte app). */
  allowStubs?: boolean;
  /** Playwright steps after ready, before the capture. */
  steps?: (page: Page) => Promise<void>;
};

const CSS = "*{animation:none!important;transition:none!important;caret-color:transparent!important} ::-webkit-scrollbar{display:none}";

/** Math.random and crypto.randomUUID return fixed sequences. */
export async function determinism(page: Page): Promise<void> {
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(() => {
    let s = 123456789;
    Math.random = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    let n = 0;
    crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}` as `${string}-${string}-${string}-${string}-${string}`;
  });
}

export async function waitReady(page: Page, allowStubs = false): Promise<void> {
  await page.waitForSelector("body[data-scene-ready]", { timeout: 60_000 });
  await page.addStyleTag({ content: CSS });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(["1em 'Inter Variable'", "1em 'Symbols Nerd Font Mono'"].map((f) => document.fonts.load(f, "Aa").catch(() => [])));
    await document.fonts.ready;
  });
  const fonts = await page.evaluate(() => ({ inter: document.fonts.check("1em 'Inter Variable'"), nerd: document.fonts.check("1em 'Symbols Nerd Font'") }));
  expect(fonts, "fonts loaded").toEqual({ inter: true, nerd: true });
  if (!allowStubs) {
    await expect(page.locator("[data-loading]")).toHaveCount(0);
    await expect(page.locator("[data-stub]")).toHaveCount(0);
  }
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/**
 * Wait until the page is calm: no DOM mutation and no change of `document.activeElement` for `quietFrames` consecutive animation frames.
 * Cause of the React flake it removes: focus effects of the app retry on rAF (autofocus of the prompt vs a dialog taking focus: focus ring on the composer or on the menu button that gets focus back),
 * and `useSmoothText` reveals streamed text frame by frame in real time (`performance.now`, not the fixed clock). Both end after a few frames, but a shot taken earlier catches a random stage.
 * The cap only bounds scenes that mutate forever; hitting it is not an error.
 */
export async function settleUi(page: Page, quietFrames = 30, maxMs = 5000): Promise<void> {
  await page.evaluate(
    ({ quiet, max }) =>
      new Promise<void>((resolve) => {
        let dirty = true;
        const mo = new MutationObserver(() => { dirty = true; });
        mo.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
        let active = document.activeElement;
        let calm = 0;
        const t0 = performance.now();
        const frame = () => {
          if (document.activeElement !== active) { active = document.activeElement; dirty = true; }
          calm = dirty ? 0 : calm + 1;
          dirty = false;
          if (calm >= quiet || performance.now() - t0 > max) { mo.disconnect(); resolve(); } else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
    { quiet: quietFrames, max: maxMs },
  );
}

/**
 * Force a full repaint and re-raster of the page: toggle `opacity: 0.999` on <html> for two frames (no layout change, no focus or DOM effect).
 * Cause it removes: with identical DOM, layout (all element rects equal), CSS and focus, fresh loads of the same scene differ by +-1..6 levels on rounded-corner AA of focus rings and on glyph edges
 * (`chrome-sidebar-search` dark desktop: 1 px at the input ring corner, two states in 20 loads; `chrome-dialog-mcp` light desktop: composer behind the scrim, 3 states in 20 loads).
 * A page screenshotted five times over 3 s is stable, so the state is fixed at load: Chromium partial raster re-rasterizes only the invalidated rect of a tile (focus change, caret, late layout) and AA at the edge of that rect depends on the order of invalidations.
 * `--disable-partial-raster` gives one hash in 10 of 10 loads of both scenes; the toggle gives the same two hashes in 14 of 14 loads each (a viewport resize does not: it still leaves 2 states).
 * Must run last, after the page is calm: a later invalidation would partially raster again.
 */
export async function resetRaster(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const el = document.documentElement;
        const old = el.style.opacity;
        const frames = (n: number, then: () => void) => requestAnimationFrame(() => (n > 1 ? frames(n - 1, then) : then()));
        el.style.opacity = "0.999";
        frames(2, () => {
          el.style.opacity = old;
          frames(2, resolve);
        });
      }),
  );
}

export async function openScene(page: Page, scene: string, o: ShootOptions = {}): Promise<void> {
  if (process.env.PARITY_DEBUG) { page.on("console", (m) => console.log("[page]", m.type(), m.text().slice(0, 200))); page.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 300))); }
  await page.setViewportSize(VIEWPORTS[o.viewport ?? "desktop"]);
  await determinism(page);
  const url = `/scenes.html?scene=${encodeURIComponent(scene)}&theme=${o.theme ?? "light"}`;
  // A Vite dev server that re-optimizes dependencies answers 504 "Outdated Optimize Dep" to the page in flight: load again.
  for (let i = 0; i < 5; i++) {
    await page.goto(url);
    if (await page.waitForSelector("body[data-scene-ready]", { timeout: i === 4 ? 60_000 : 30_000 }).then(() => true, () => false)) break;
  }
  await waitReady(page, o.allowStubs);
  await o.steps?.(page);
  await settleUi(page);
  await resetRaster(page);
}

export async function shoot(page: Page, scene: string, o: ShootOptions = {}, info?: TestInfo): Promise<void> {
  const { test } = await import("@playwright/test");
  const testInfo = info ?? test.info();
  const name = `${scene}-${o.theme ?? "light"}-${o.viewport ?? "desktop"}.png`;
  const th = await thresholdFor(o.thresholdKey ?? "", name.replace(/\.png$/, ""), scene);
  const mask = [...(th?.mask ?? []), ...(o.mask ?? [])].map((s) => page.locator(s));
  await openScene(page, scene, o);
  if (testInfo.project.name === "react") {
    const path = testInfo.snapshotPath(name);
    mkdirSync(dirname(path), { recursive: true });
    await page.screenshot({ path, animations: "disabled", caret: "hide", mask, scale: "css" });
    return;
  }
  await expect(page).toHaveScreenshot(name, { maxDiffPixelRatio: th?.maxDiffPixelRatio ?? DEFAULT_MAX_DIFF_PIXEL_RATIO, mask, animations: "disabled", caret: "hide", scale: "css" });
}
