// Spec screen "tabs".
import { DEMO_API, MIN } from "../common.ts";
import { base, done, ids, sessions, type Shot } from "./base.ts";

const many = Array.from({ length: 14 }, (_, i) => done(`aaaaaaaa-0000-4000-8000-${String(i).padStart(12, "0")}`, `Task ${i + 1}: ${["tidy imports", "add a spinner", "cache the cart", "fix the footer", "rename a hook"][i % 5]}`, (i + 3) * MIN, i % 3 === 2 ? { cwd: DEMO_API } : {}));
const tabs = (list: { info: { id: string } }[]) => JSON.stringify(list.map((s) => s.info.id));
const grouping = (value: string) => ({ "claude-ui.tabGrouping": value });

export const tabsShots: Shot[] = [
  { name: "chrome-tabs-few", scene: base({ storage: { "claude-ui.tabs": tabs(sessions.slice(0, 3)), ...grouping("none") } }) },
  { name: "chrome-tabs-overflow", scene: base({ sessions: [...sessions, ...many], storage: { "claude-ui.tabs": tabs([...sessions.slice(0, 5), ...many]), ...grouping("none") } }) },
  { name: "chrome-tabs-grouped", scene: base({ storage: grouping("project") }) },
  {
    name: "chrome-tabs-switcher",
    viewports: ["phone"],
    scene: base(),
    steps: async (page) => {
      await page.getByTestId("tab-switcher").click();
      await page.waitForTimeout(200);
    },
  },
  {
    name: "chrome-tabs-context-menu",
    viewports: ["desktop"],
    scene: base({ storage: grouping("none") }),
    steps: async (page) => {
      await page.getByTestId("tab").nth(1).click({ button: "right" });
      await page.getByRole("menu").first().waitFor();
    },
  },
  {
    name: "chrome-tabs-split",
    viewports: ["desktop"],
    scene: base({ storage: { "claude-ui.split": JSON.stringify({ dir: "row", ids: [ids.coupon, ids.badge], at: 0, ratio: 0.5 }) } }),
    steps: async (page) => void (await page.getByTestId("tab-split-mark").first().waitFor()),
  },
  {
    name: "chrome-tabs-docked",
    viewports: ["desktop"],
    scene: base({ storage: { "claude-ui.dockedSessions": JSON.stringify({ [ids.badge]: "side", [ids.tests]: "bottom" }) } }),
    steps: async (page) => void (await page.getByTestId("docked-tab").first().waitFor()),
  },
];
