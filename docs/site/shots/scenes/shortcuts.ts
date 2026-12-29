// The Keyboard shortcuts dialog.
import type { Scene } from "../scene.ts";
import { base } from "./workspace.ts";

export const scene: Scene = {
  ...base,
  steps: async (page) => {
    await page.keyboard.press("Control+/");
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(600);
  },
};
