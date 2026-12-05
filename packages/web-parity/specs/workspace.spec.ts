// @module-tag user-visible
// Screenshot parity of the workspace area (files, file tab, find, viewer/diffs, terminal, git changes, git graph, worktrees/projects).
// One test per state x theme x viewport; the states live in fixtures/workspace/.
import { test } from "@playwright/test";
import { shoot, type ViewportName } from "../harness/shoot.ts";
import { STATES } from "../fixtures/workspace/index.ts";

for (const s of STATES) {
  for (const theme of ["light", "dark"] as const) {
    for (const viewport of (s.desktopOnly ? ["desktop"] : ["desktop", "phone"]) as ViewportName[]) {
      test(`${s.name} ${theme} ${viewport}`, async ({ page }) => {
        await shoot(page, s.name, { theme, viewport, steps: s.steps });
      });
    }
  }
}
