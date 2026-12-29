// The coffee button in the titlebar, switched on.
import type { Scene } from "../scene.ts";
import { base } from "./workspace.ts";

export const scene: Scene = {
  ...base,
  storage: { ...base.storage, "claude-ui.keepAwake": JSON.stringify({ on: true, onlyRunning: false }) },
};
