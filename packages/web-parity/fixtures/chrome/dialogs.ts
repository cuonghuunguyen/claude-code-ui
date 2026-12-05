// Spec screen "dialogs": MCP, plugins, skills, shells, addons, addon preview, shortcuts, keep-awake.
import type { Page } from "@playwright/test";
import type { AddonInfo, InstalledPlugin, McpServerInfo, SkillRow } from "@claude-ui/protocol";
import { assistantText, DEMO, NOW, session, toolCall, userText } from "../common.ts";
import { base, ids, sessions, type Shot } from "./base.ts";
import { openSettings } from "./settings.ts";

const slash = (cmd: string) => async (page: Page) => {
  const box = page.locator('[data-testid="prompt-box"] textarea').first();
  await box.click();
  await box.fill(cmd);
  await box.press("Enter");
};

const servers: McpServerInfo[] = [
  { name: "shop-db", status: "connected", scope: "project", config: { type: "stdio", command: "npx shop-db-mcp" }, serverInfo: { name: "shop-db", version: "1.2.0" }, tools: [{ name: "query", readOnly: true }, { name: "migrate", destructive: true }] },
  { name: "docs", status: "needs-auth", scope: "user", config: { type: "http", url: "https://docs.example.com/mcp" } },
  { name: "metrics", status: "failed", scope: "local", error: "Connection refused", config: { type: "sse", url: "https://metrics.example.com/sse" } },
];
const installed: InstalledPlugin[] = [
  { id: "shop-tools@acme", version: "1.0.0", scope: "user", enabled: true, description: "Checkout helpers", updatable: false },
  { id: "lint-fixer@acme", version: "0.4.2", scope: "project", enabled: false, description: "Fixes lint errors", updatable: true },
];
const skills: SkillRow[] = [
  { name: "review", displayName: "review", description: "Review a pull request", source: "user", tokens: 120, state: "on", advertised: true },
  { name: "deploy", displayName: "deploy", description: "Deploy the shop", source: "project", tokens: 340, state: "name-only", advertised: true },
  { name: "init", displayName: "init", description: "Create a CLAUDE.md", source: "built-in", state: "off", advertised: false },
];
const addon = (name: string, state: AddonInfo["state"]): AddonInfo => ({
  name, source: { kind: "local", path: `/home/demo/addons/${name}` }, approved: state === "enabled" ? ["theme"] : [], state,
  manifest: { name, version: "1.0.0", description: `${name} addon`, capabilities: ["theme"], themes: [{ id: name, name: `${name} theme` } as never], views: [], commands: [], renderers: [] },
});
const addons = [addon("sunset", "enabled"), addon("midnight", "needs_approval")];

const shellSession = session(ids.coupon, { title: "Add coupon codes at checkout", lastActivity: NOW }, [
  userText("u", "Start the dev server."),
  toolCall("sh1", "Bash", { command: "npm run dev", description: "Dev server", run_in_background: true }, "running"),
  toolCall("sh2", "Bash", { command: "npm run build", description: "Build", run_in_background: true }),
  assistantText("a", "Started."),
]);
const withShells = base({ sessions: [shellSession, ...sessions.slice(1)], replies: { "mcp.list": { servers }, "plugins.list": { installed, available: [], marketplaces: [] }, "skills.list": { skills }, "addons.list": { addons, picks: {} } } });
const scene = { ...withShells, projects: [DEMO, ...withShells.projects.slice(1)] };

export const dialogShots: Shot[] = [
  { name: "chrome-dialog-mcp", scene, steps: async (page) => { await slash("/mcp")(page); await page.getByTestId("mcp-list").waitFor(); } },
  { name: "chrome-dialog-plugins", scene, steps: async (page) => { await slash("/plugins")(page); await page.getByRole("dialog").waitFor(); await page.waitForTimeout(300); } },
  { name: "chrome-dialog-skills", scene, steps: async (page) => { await slash("/skills")(page); await page.getByRole("dialog").waitFor(); await page.waitForTimeout(300); } },
  { name: "chrome-dialog-shells", scene, steps: async (page) => { await slash("/tasks")(page); await page.getByTestId("shell-row").first().waitFor(); } },
  { name: "chrome-dialog-addons", scene, steps: async (page) => { await openSettings(page, "general"); await page.getByTestId("settings-manage-addons").click(); await page.getByRole("dialog").waitFor(); await page.waitForTimeout(300); } },
  { name: "chrome-dialog-addon-preview", scene: { ...scene, hash: "#/addon-preview" }, steps: async (page) => void (await page.waitForTimeout(500)) },
  { name: "chrome-dialog-shortcuts", scene, steps: async (page) => { await openSettings(page, "general"); await page.getByTestId("settings-shortcuts").click(); await page.getByTestId("shortcuts-filter").waitFor(); } },
  { name: "chrome-dialog-keep-awake", viewports: ["desktop"], scene, steps: async (page) => { await page.getByTestId("keep-awake").hover(); await page.waitForTimeout(600); } },
];
