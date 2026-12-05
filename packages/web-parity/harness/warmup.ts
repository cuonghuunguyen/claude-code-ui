// Global setup: a cold Vite dev server discovers dependencies while the first page loads, re-optimizes and invalidates that page ("Outdated Optimize Dep").
// Load each app once before the tests, reloading until the scene is ready, so every test meets a warm server.
import { chromium, type FullConfig } from "@playwright/test";

export default async function warmup(config: FullConfig): Promise<void> {
  const browser = await chromium.launch();
  try {
    for (const p of config.projects) {
      const baseURL = p.use.baseURL;
      if (!baseURL) continue;
      const page = await browser.newPage();
      let stale = 0;
      page.on("response", (r) => r.status() === 504 && stale++);
      const deadline = Date.now() + 400_000;
      // Done after two loads in a row that were ready without one 504: Vite stopped discovering dependencies.
      for (let clean = 0; clean < 2 && Date.now() < deadline; ) {
        stale = 0;
        await page.goto(`${baseURL}/scenes.html?scene=empty&theme=dark`).catch(() => {});
        const ok = await page.waitForSelector("body[data-scene-ready]", { timeout: 40_000 }).then(() => true, () => false);
        await page.waitForLoadState("networkidle").catch(() => {});
        clean = ok && stale === 0 ? clean + 1 : 0;
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
