// Workspace states: terminal.
import { openPane, sceneMap, wsScene, type WsState } from "./base.ts";

const prompt = "\x1b[32mdemo@demo-shop\x1b[0m:\x1b[34m~/demo-shop\x1b[0m$ ";
const output =
  `${prompt}npm test -- checkout\r\n\r\n \x1b[32m✓\x1b[0m src/checkout/cart.test.ts (6)\r\n \x1b[32m✓\x1b[0m src/checkout/coupons.test.ts (8)\r\n\r\n` +
  ` Test Files  \x1b[32m2 passed\x1b[0m (2)\r\n      Tests  \x1b[32m14 passed\x1b[0m (14)\r\n   Duration  1.82s\r\n\r\n${prompt}`;

export const STATES: WsState[] = [
  {
    name: "ws-terminal",
    scene: wsScene("files", { terminals: { t1: { title: "Terminal 1", output } } }, { "claude-ui.terminalOpen": "1", "claude-ui.terminalActive": "t1" }),
    steps: async (page) => {
      await openPane(page, "terminal");
      await page.getByTestId("terminal-view").first().waitFor();
      await page.getByText("14 passed").first().waitFor();
    },
  },
];
export const scenes = sceneMap(STATES);

/** The xterm cursor blinks. */
export const thresholds = { "ws-terminal": { reason: "xterm cursor blink", mask: [".xterm-cursor-layer", ".xterm-cursor"] } };
