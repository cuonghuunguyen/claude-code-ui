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
- `harness/`: `scenes.html` + `react-main.tsx` / `svelte-main.ts` (entries), `*.vite.config.ts`, `fake-daemon-plugin.ts` (redirects `client.ts` to `fake-client.ts`), `scene.ts` (re-exports from docs shots), `scenes.ts` (scene registry, Vite), `merge.ts`, `shoot.ts`, `thresholds.ts`.
- `fixtures/common.ts`: shared constants and data for scenes, plus the `empty` scene.
- `specs/`: `smoke.spec.ts` (empty scene + `:root` custom property equality).

## Fixture contract

Every file under `fixtures/**/*.ts` (any depth) may export:

```ts
export const scenes: Record<string, Scene> = { "session-short-chat": { ... } };      // scene name -> Scene
export const thresholds: Record<string, Threshold> = {                                // optional
  "session-short-chat-light-desktop": { reason: "why Svelte may differ", maxDiffPixelRatio: 0.001, mask: [".x"] },
};
```

- Scene names are global (the `?scene=` value and the PNG prefix). A duplicate scene or threshold name across files throws (at load, in the browser entry for scenes and in the Playwright process for thresholds).
- A threshold key is `thresholdKey` of `shoot()`, else the PNG name without extension, else the scene name. A `reason` is mandatory (empty throws).
- `harness/scenes.ts` globs the fixtures (`import.meta.glob`, eager) and `harness/thresholds.ts` reads them from disk; adding a fixture needs no harness edit. Only `scenes` and `thresholds` are read; other exports are free.

## Thresholds

Default `maxDiffPixelRatio` is 0. A tolerance or mask is a `thresholds` entry of a fixture file (see Fixture contract) with a mandatory `reason`.
