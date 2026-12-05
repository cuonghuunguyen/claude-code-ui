// New session tab: empty, pickers open, OpenCode engine.
import type { ListResult, ModelInfo } from "@claude-ui/protocol";
import { ALL_CAPABILITIES } from "@claude-ui/protocol";
import { MODES, session, userText, assistantText, NOW, MIN, projects, DEMO_API } from "../common.ts";
import type { Scene } from "../../harness/scene.ts";
import { clickToolbar, settle, type State, sceneOf } from "./types.ts";

const base: Scene = {
  hash: "#new",
  sessions: [
    session("5d1c2a10-6f3e-4b7a-9a41-0c2b7e8f1a01", { title: "Add coupon codes at checkout", lastActivity: NOW - 25 * MIN }, [userText("u", "Add coupon codes."), assistantText("a", "Done.")]),
    session("c3a5e7f9-4b26-4d8a-8f1c-5a2b7d9e4f04", { title: "Upgrade the payment SDK", cwd: DEMO_API, lastActivity: NOW - 26 * 60 * MIN }, [userText("u", "Upgrade."), assistantText("a", "Done.")]),
  ],
  projects,
  storage: { "claude-ui.tabs": JSON.stringify(["new"]) },
};

const OC = { ...ALL_CAPABILITIES, permissionModes: ["config", "default", "acceptEdits"] as never[], planMeter: false, account: false, agents: true };
const OC_MODELS: ModelInfo[] = [
  { value: "default", displayName: "Default (OpenCode Zen Big Pickle)", description: "", group: "OpenCode" },
  { value: "opencode/big-pickle", displayName: "Big Pickle", description: "", group: "OpenCode Zen" },
  ...["Alpha", "Bravo", "Charlie"].map((n) => ({ value: `demo-ai/${n.toLowerCase()}`, displayName: `Demo ${n}`, description: "", group: "Demo AI" })),
];
const engines = (): ListResult => ({
  sessions: base.sessions.map((s) => s.info),
  projects,
  recentProjects: [],
  permissionModes: [...MODES],
  engines: [
    { engine: "claude", capabilities: ALL_CAPABILITIES, permissionModes: [...MODES] },
    { engine: "opencode", capabilities: OC, permissionModes: ["config", "default", "acceptEdits"] },
  ],
});
const withEngines: Scene = { ...base, replies: { "session.list": engines, "session.agents": { agents: [{ name: "build", description: "The default agent" }, { name: "plan", description: "Plans, never edits" }] }, "models.list": (req: { engine?: unknown }) => ({ models: req.engine === "opencode" ? OC_MODELS : [{ value: "default", displayName: "Default (recommended)", description: "" }] }) } };

export const states: Record<string, State> = {
  "session-new-empty": { scene: base },
  "session-new-engine-picker": { scene: withEngines, steps: async (p) => { await p.getByTestId("engine-chip").click(); await settle(p); } },
  "session-new-project-picker": { scene: base, steps: async (p) => { await p.getByTestId("project-chip").click(); await settle(p); } },
  "session-new-mode-select": { scene: base, steps: async (p) => { await clickToolbar(p, "mode-select"); await settle(p); } },
  "session-new-opencode": {
    scene: withEngines,
    steps: async (p) => { await p.getByTestId("engine-chip").click(); await p.getByRole("option", { name: /OpenCode/ }).click(); await settle(p, 600); },
  },
};

/** Contract of harness/scenes.ts: the scenes of this file by name. */
export const scenes = sceneOf(states);
