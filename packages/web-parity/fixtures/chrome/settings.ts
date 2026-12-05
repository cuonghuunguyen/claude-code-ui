// Spec screen "settings": one shot per group of the Settings dialog (the plan's tabs live in these groups), the label dialog, the project settings dialog.
import type { Page } from "@playwright/test";
import { SETTINGS } from "../../../../docs/site/shots/defaults.ts";
import { base, openSidebar, type Shot } from "./base.ts";

const settingsReply = {
  ...SETTINGS,
  settings: { ...SETTINGS.settings, jira: { url: "https://acme.atlassian.net", email: "alice@example.com", template: "{type}/{key}-{summary}", jql: "project = PROJ" }, performance: { monitor: true }, opencode: { path: "/usr/local/bin/opencode" }, claude: { account: "work" }, editor: { command: "code", name: "VS Code" } },
  daemon: { host: "demo-host", version: "1.8.0", editors: [{ id: "vscode", label: "VS Code" }, { id: "custom", label: "Custom command" }], keepAwake: { supported: true }, shortcut: { installed: false } },
  claudeAccounts: [{ id: "work", name: "Work account" }, { id: "personal", name: "Personal" }],
  jiraToken: true,
};
const scene = base({ replies: { "settings.get": settingsReply } });

export async function openSettings(page: Page, group: string) {
  await openSidebar(page);
  await page.getByTestId("open-settings").first().click();
  await page.getByTestId(`settings-group-${group}`).first().waitFor();
  await page.getByTestId(`settings-group-${group}`).first().click();
  await page.waitForTimeout(300);
}

const GROUPS = ["general", "appearance", "layout", "sessions", "orchestration", "engines", "jira", "files", "sides", "launcher", "help"] as const;

export const settingsShots: Shot[] = [
  ...GROUPS.map((g): Shot => ({ name: `chrome-settings-${g}`, scene, steps: (page) => openSettings(page, g) })),
  {
    name: "chrome-settings-project",
    scene,
    steps: async (page) => {
      await openSettings(page, "files");
      await page.getByTestId("settings-project-settings").click();
      await page.getByTestId("project-label").waitFor();
    },
  },
  {
    name: "chrome-settings-label-dialog",
    scene,
    steps: async (page) => {
      await openSettings(page, "files");
      await page.getByTestId("settings-project-settings").click();
      await page.getByTestId("project-label-edit").click();
      await page.getByTestId("label-dialog").waitFor();
    },
  },
];
