// The right-click menu of a project row in the sidebar.
import type { Scene } from "../scene.ts";
import { DEMO } from "../demo.ts";
import { base } from "./workspace.ts";

export const scene: Scene = {
  ...base,
  steps: async (page) => {
    await page.locator(`[data-testid="session-group"][data-cwd="${DEMO}"] [data-testid="group-toggle"]`).click({ button: "right" });
    await page.getByRole("menuitem", { name: /Remove from list/ }).waitFor();
  },
};
