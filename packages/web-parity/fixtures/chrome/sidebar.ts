// Spec screen "sidebar".
import { base, openSidebar, type Shot } from "./base.ts";

const withSidebar = (steps?: Shot["steps"]): Shot["steps"] => async (page) => {
  await openSidebar(page);
  await steps?.(page);
};
const row = (page: import("@playwright/test").Page, title: string) => page.getByTestId("session-item").filter({ hasText: title }).first();

export const sidebarShots: Shot[] = [
  { name: "chrome-sidebar-list", scene: base(), steps: withSidebar() },
  { name: "chrome-sidebar-grouped", scene: base({ storage: { "claude-ui.sidebarView": JSON.stringify({ group: "project" }) } }), steps: withSidebar() },
  {
    name: "chrome-sidebar-search",
    scene: base(),
    steps: withSidebar(async (page) => {
      await page.getByTestId("session-search").fill("cart");
      await page.waitForTimeout(400);
    }),
  },
  {
    name: "chrome-sidebar-filters",
    scene: base(),
    steps: withSidebar(async (page) => {
      await page.getByTestId("sidebar-options").click();
      await page.getByTestId("sidebar-options-menu").waitFor();
    }),
  },
  {
    name: "chrome-sidebar-archived",
    scene: base(),
    steps: withSidebar(async (page) => {
      await page.getByTestId("sidebar-options").click();
      await page.getByTestId("sidebar-opt-archived").click();
      await page.keyboard.press("Escape");
      await page.getByTestId("archived-caption").waitFor();
    }),
  },
  {
    name: "chrome-sidebar-session-menu",
    scene: base(),
    steps: withSidebar(async (page) => {
      await row(page, "Write product page tests").click({ button: "right" });
      await page.getByTestId("action-rename").waitFor();
    }),
  },
  {
    name: "chrome-sidebar-inline-rename",
    scene: base(),
    steps: withSidebar(async (page) => {
      await row(page, "Write product page tests").click({ button: "right" });
      await page.getByTestId("action-rename").click();
      await page.getByTestId("rename-input").waitFor();
    }),
  },
  {
    name: "chrome-sidebar-delete-dialog",
    scene: base(),
    steps: withSidebar(async (page) => {
      await row(page, "Write product page tests").click({ button: "right" });
      await page.getByTestId("action-delete").click();
      await page.getByTestId("delete-dialog").waitFor();
    }),
  },
];
