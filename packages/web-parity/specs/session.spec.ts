// @module-tag user-visible
// Visual parity of the session area: new session tab, transcript, tool cards, composer, requests, side panes.
// The same scenes run in both projects: `react` writes the baselines, `svelte` compares against them.
import { test } from "@playwright/test";
import { shoot, type ViewportName } from "../harness/shoot.ts";
import { SESSION_STATES } from "../fixtures/session/index.ts";

for (const [name, state] of Object.entries(SESSION_STATES)) {
  const viewports: ViewportName[] = state.desktopOnly ? ["desktop"] : state.phoneOnly ? ["phone"] : ["desktop", "phone"];
  for (const theme of ["light", "dark"] as const) {
    for (const viewport of viewports) {
      test(`${name} ${theme} ${viewport}`, async ({ page }) => {
        await shoot(page, name, { theme, viewport, steps: state.steps, mask: state.mask });
      });
    }
  }
}
