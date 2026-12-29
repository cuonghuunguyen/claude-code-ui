// The command palette over a session.
import type { Scene } from "../scene.ts";
import { base } from "./workspace.ts";

export const scene: Scene = {
  ...base,
  steps: async (page) => {
    await page.keyboard.press("Control+k");
    await page.waitForTimeout(800);
  },
};
