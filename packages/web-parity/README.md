# @claude-ui/web-parity

Visual parity of the React app (`packages/web`) and the Svelte app (`packages/web-svelte`). The same scene (fake daemon from `docs/site/shots`) is rendered by both; project `react` writes baselines to `.baselines/` (git-ignored), project `svelte` compares against them.

## Run

```
npm run parity -- specs/smoke.spec.ts           # both projects (svelte depends on react)
npm run parity -- --project react --grep tokens
npm run parity -- --project svelte               # needs baselines from an earlier react run
```

Set `PARITY_DEBUG=1` to print the page console. `harness/warmup.ts` loads each app once before the tests (cold Vite dev servers answer 504 while optimizing dependencies). Two Vite servers start on 5191 (react) and 5192 (svelte); override with `PARITY_REACT_PORT`, `PARITY_SVELTE_PORT`.

## Variants

`shoot(page, scene, { theme: "light" | "dark", viewport: "desktop" | "phone" })`: desktop is 1440x900, phone 390x844. One project covers all four combinations. PNG name: `<scene>-<theme>-<viewport>.png`.

## Files

- `playwright.config.ts`: projects, servers, one `snapshotPathTemplate` without project name. Playwright has no per-project `updateSnapshots`, so `shoot()` writes the baseline itself in `react` and uses `toHaveScreenshot` in `svelte`.
- `harness/`: `scenes.html` + `react-main.tsx` / `svelte-main.ts` (entries), `*.vite.config.ts`, `fake-daemon-plugin.ts` (redirects `client.ts` to `fake-client.ts`), `scene.ts` (re-exports from docs shots), `scenes.ts` (scene registry), `shoot.ts`, `thresholds.ts`.
- `fixtures/common.ts`: shared constants and data for scenes.
- `specs/`: `smoke.spec.ts` (empty scene + `:root` custom property equality).

## Thresholds

Default `maxDiffPixelRatio` is 0. A tolerance or mask is an entry in `harness/thresholds.ts` with a mandatory `reason`; key = PNG name without extension, or scene name, or `thresholdKey`.
