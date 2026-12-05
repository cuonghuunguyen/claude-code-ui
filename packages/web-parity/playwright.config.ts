// Visual parity: the same scenes rendered by the React app (project `react`, writes baselines) and the Svelte app (project `svelte`, compares).
// Both variants (theme light|dark, viewport desktop|phone) are chosen per shot in harness/shoot.ts, so one project covers all four.
// Playwright has no per-project updateSnapshots; `shoot()` writes the baseline itself in `react` and uses toHaveScreenshot (updateSnapshots "none") in `svelte`.
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const reactPort = Number(process.env.PARITY_REACT_PORT ?? 5191);
const sveltePort = Number(process.env.PARITY_SVELTE_PORT ?? 5192);
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const env = { ...process.env, FORCE_COLOR: "0" } as Record<string, string>;

const use = { ...devices["Desktop Chrome"], browserName: "chromium" as const, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, timezoneId: "UTC", locale: "en-US", reducedMotion: "reduce" as const };

export default defineConfig({
  testDir: "./specs",
  globalSetup: "./harness/warmup.ts",
  testMatch: "**/*.spec.ts",
  snapshotPathTemplate: `${here("./.baselines")}/{testFilePath}/{arg}{ext}`,
  updateSnapshots: "none",
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  timeout: 120_000,
  globalTimeout: 0,
  expect: { timeout: 15_000 },
  projects: [
    { name: "react", use: { ...use, baseURL: `http://127.0.0.1:${reactPort}` } },
    { name: "svelte", dependencies: ["react"], use: { ...use, baseURL: `http://127.0.0.1:${sveltePort}` } },
  ],
  webServer: [
    { command: `npx vite --config harness/react.vite.config.ts --port ${reactPort} --strictPort`, url: `http://127.0.0.1:${reactPort}/scenes.html`, reuseExistingServer: !process.env.CI, timeout: 120_000, env },
    { command: `npx vite --config harness/svelte.vite.config.ts --port ${sveltePort} --strictPort`, url: `http://127.0.0.1:${sveltePort}/scenes.html`, reuseExistingServer: !process.env.CI, timeout: 120_000, env },
  ],
});
