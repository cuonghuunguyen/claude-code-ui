// Spec screens "guide" and "color themes".
import { THEMES } from "../../../web/src/themes.ts";
import { base, type Shot } from "./base.ts";

export const guideShots: Shot[] = [
  {
    name: "chrome-guide-first-step",
    scene: base({ hash: "#new", storage: { "claude-ui.guide": JSON.stringify({ v: 1, origin: "new", basics: "pending", session: "pending" }), "claude-ui.tabs": JSON.stringify(["new"]) } }),
    steps: async (page) => void (await page.getByTestId("guide-popover").waitFor()),
  },
];

/** One session scene per colour theme, desktop only; light and dark. */
export const themeShots: Shot[] = THEMES.map((t): Shot => ({ name: `chrome-theme-${t.id}`, viewports: ["desktop"], scene: base({ storage: { "claude-ui.colorTheme": t.id } }) }));
