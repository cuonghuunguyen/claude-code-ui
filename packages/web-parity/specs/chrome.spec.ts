// @module-tag user-visible
// Screenshot parity of the chrome area (app, sidebar, tabs, focus, settings, dialogs, guide, colour themes): the React app writes the baselines, the Svelte app compares.
import { test } from "@playwright/test";
import { chromeShots } from "../fixtures/chrome/index.ts";
import { shoot } from "../harness/shoot.ts";

for (const shot of chromeShots) {
  for (const viewport of shot.viewports ?? (["desktop", "phone"] as const)) {
    for (const theme of ["light", "dark"] as const) {
      test(`${shot.name} ${theme} ${viewport}`, async ({ page }) => {
        await shoot(page, shot.name, { theme, viewport, steps: shot.steps, mask: shot.mask, thresholdKey: shot.thresholdKey });
      });
    }
  }
}
