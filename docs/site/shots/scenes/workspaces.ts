// The workspace menu open at the top of the sidebar.
import type { SettingsResult } from "@claude-ui/protocol";
import type { Scene } from "../scene.ts";
import { DEMO, DEMO_API } from "../demo.ts";
import { SETTINGS } from "../defaults.ts";
import { base } from "./workspace.ts";

export const scene: Scene = {
  ...base,
  replies: {
    "settings.get": {
      ...SETTINGS,
      settings: { ...SETTINGS.settings, workspaces: { list: [{ id: "shop", name: "Shop", icon: "🛒", projects: [DEMO, DEMO_API] }, { id: "api", name: "API only", icon: "🔌", projects: [DEMO_API] }] } },
    } satisfies SettingsResult,
  },
  steps: async (page) => {
    await page.getByTestId("workspace-button").click();
    await page.getByTestId("workspace-menu").waitFor();
    await page.waitForTimeout(400);
  },
  clip: { x: 0, y: 0, width: 760, height: 480 },
};
