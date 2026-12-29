// The Changes panel, wide, with the files of the working tree and their diffs.
import type { Scene } from "../scene.ts";
import { base, widen } from "./workspace.ts";

export const scene: Scene = {
  ...base,
  steps: async (page) => {
    await widen(page, 9);
    await page.waitForTimeout(800);
  },
};
