// The timeline alone: a prompt, an edit card, a test run and the answer.
import type { Scene } from "../scene.ts";
import { base, openCards } from "./workspace.ts";

export const scene: Scene = { ...base, storage: { ...base.storage, "claude-ui.sidePanelHidden": "1" }, steps: openCards };
