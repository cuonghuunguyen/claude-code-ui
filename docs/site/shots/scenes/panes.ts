// The side panel on Files and the terminal docked at the bottom.
import type { Scene } from "../scene.ts";
import { base } from "./workspace.ts";

const prompt = "\x1b[32mdemo@demo-shop\x1b[0m:\x1b[34m~/demo-shop\x1b[0m$ ";

export const scene: Scene = {
  ...base,
  storage: { ...base.storage, "claude-ui.paneTabs": JSON.stringify({ side: "files" }), "claude-ui.terminalOpen": "1" },
  terminals: { t1: { title: "Terminal 1", output: `${prompt}git status -s\r\n M src/checkout/cart.ts\r\n M src/checkout/cart.test.ts\r\n?? src/checkout/coupons.ts\r\n${prompt}` } },
};
