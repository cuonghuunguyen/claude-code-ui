# Svelte 5 replaces React for the web UI

The web UI (`packages/web-svelte`) is a Svelte 5 app and is the only web app; the React app is removed (it stays in git history, last at the commit before this change). `packages/web` keeps the pure logic (store, reducers, models, i18n catalogs, tokens, public assets) that the Svelte app imports as `@web/...`; it has no build of its own. The daemon, the e2e suite and the published package serve `packages/web-svelte/dist`. `CLAUDE_UI_WEB_ROOT` still overrides the web root.

## Why

Measured on the same daemon with the same load (100 sessions, 3 live streams, 3 tabs, phone page 390x844, CPU throttle 6x, link 1000 kbps; median of 3 runs per build; after the DOM and reload fixes of the port):

| metric | React | Svelte |
|---|---|---|
| main-thread time per streamed event | 4.7 ms | 4.6 ms |
| event to frame p50 / p95 (before fixes) | 58.7 / 119.3 ms | 47.6 / 99.4 ms |
| long-task time per 100 events | 83 ms | 13 ms |
| reload `cachedMs` | 827 ms | 610 ms |
| reload longest task | 386 ms | 254 ms |
| heap after stream and GC | 33.4 MB | 35.5 MB |
| first-load JS (raw / gzip) | 2335 / 733 KiB | 2310 / 712 KiB |
| missed events | 0 | 0 |

Svelte has fewer long tasks and a faster cached reload; first-load size is 1% smaller. The gain is moderate: React is slightly lighter in memory (+2 MB for Svelte) and its entry chunk is smaller (912 vs 1023 KiB raw) because React lazy-loads `App`; the first load is what matters and is smaller for Svelte. No metric got worse in a way a user sees.

## Consequences

- One UI stack to maintain; no React-vs-Svelte parity harness (`packages/web-parity` is removed, recoverable from git).
- Svelte renders about 18.5k DOM nodes after the stream against 3.0k for React (block anchors and cached `<template>` contents, no layout boxes). Fewer components per sidebar row is the follow-up if large sessions show style or layout cost.
- The React component tests were removed with the components. Pure logic tests stay. Component tests are ported to `packages/web-svelte`; until each is ported, its behaviour is covered by the e2e suite and the logic tests only.
- `i18n-hardcoded.test.ts` (no literal UI text in components) scanned `.tsx` only; a Svelte equivalent is a follow-up.
- The entry-size budget (`packages/web-svelte/scripts/check-entry-size.mjs`) is set from the Svelte build.

## Considered options

- **Keep both apps**: doubles every UI change and the test surface for no user gain.
- **Stay on React**: no measured regression to fix; rejected because the Svelte app is at parity and streams with fewer long tasks.
