// Two sessions side by side.
import type { Scene } from "../scene.ts";
import { API, base, ID } from "./workspace.ts";

export const scene: Scene = {
  ...base,
  storage: { ...base.storage, "claude-ui.sidePanelHidden": "1", "claude-ui.split": JSON.stringify({ dir: "row", ids: [ID, API], at: 0, ratio: 0.5 }) },
};
