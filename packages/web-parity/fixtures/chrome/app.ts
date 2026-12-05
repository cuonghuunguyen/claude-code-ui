// Spec screen "app": no projects, update banner, stale toast, toast stack.
import type { Part } from "@claude-ui/protocol";
import { MIN, NOW, session, userText } from "../common.ts";
import { base, sessions, type Shot } from "./base.ts";

const STALE = "The daemon runs older code than the installed app. Restart it to get the new tools.";

/** A session that asks for a permission: the notification card appears for it. */
const ask = (id: string, title: string, command: string, ago: number) =>
  session(id, { title, state: "needs_input", lastActivity: NOW - ago }, [
    userText("u", `${title}.`),
    { type: "permission_request", id: `p-${id}`, requestId: `p-${id}`, toolUseId: `t-${id}`, tool: "Bash", input: { command }, suggestions: [], settled: false, at: NOW - ago, tier: "low" } as Part,
  ]);

const asking = [ask("11111111-aaaa-4b7a-9a41-0c2b7e8f1a91", "Run the checkout tests", "npm run test -- checkout", 2 * MIN), ask("22222222-bbbb-4b7a-9a41-0c2b7e8f1a92", "Clean the build folder", "rm -rf dist", MIN)];

export const appShots: Shot[] = [
  { name: "chrome-app-no-projects", scene: { hash: "#new", sessions: [], projects: [], storage: { "claude-ui.tabs": JSON.stringify(["new"]) } } },
  {
    name: "chrome-app-update-banner",
    scene: { ...base(), events: [{ type: "update_available", version: "9.9.0", current: "1.8.0" }] },
    steps: async (page) => void (await page.getByTestId("update-toast").waitFor()),
  },
  {
    name: "chrome-app-stale-toast",
    scene: { ...base(), events: [{ type: "daemon_stale", note: STALE }] },
    steps: async (page) => void (await page.getByTestId("stale-toast").waitFor()),
  },
  {
    name: "chrome-app-toast-stack",
    scene: {
      ...base({ sessions: [...sessions.slice(0, 5), ...asking], storage: { "claude-ui.inAppNotifications": "1" } }),
      events: [{ type: "update_available", version: "9.9.0", current: "1.8.0" }, ...asking.map((s) => ({ type: "event" as const, sessionId: s.info.id, seq: 100, part: s.parts[1]! }))],
    },
    steps: async (page) => {
      await page.getByTestId("update-toast").waitFor();
      await page.getByTestId("notification").first().waitFor();
    },
  },
  { name: "chrome-app-pairing-form", scene: { ...base(), connection: "unauthorized" }, steps: async (page) => void (await page.getByTestId("pairing-needed").waitFor()) },
  { name: "chrome-app-badge-connecting", scene: { ...base(), connection: "reconnecting" }, viewports: ["desktop"], steps: async (page) => void (await page.getByTestId("connection-status").waitFor()) },
  { name: "chrome-app-badge-offline", scene: { ...base(), connection: "offline" }, viewports: ["desktop"], steps: async (page) => void (await page.getByTestId("connection-status").waitFor()) },
];
