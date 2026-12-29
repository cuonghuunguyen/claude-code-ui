// The New session tab with the Codex engine (experimental) picked: the Engine chip and the model picker open.
import type { ListResult, ModelInfo } from "@claude-ui/protocol";
import { ALL_CAPABILITIES } from "@claude-ui/protocol";
import type { Scene } from "../scene.ts";
import { scene as newSession } from "./new-session.ts";
import { ASSISTANT, MODES } from "../demo.ts";

const CODEX_MODES = ["default", "acceptEdits", "plan", "dontAsk", "auto"] as never[];
const CODEX = { ...ALL_CAPABILITIES, permissionModes: CODEX_MODES, modelList: "onDemand" as const, planMeter: true, account: false, agents: false };
const MODELS: ModelInfo[] = [
  { value: "default", displayName: "Default", description: "" },
  ...["Alpha", "Bravo"].map((n) => ({ value: `demo-${n.toLowerCase()}`, displayName: `Demo ${n}`, description: "" })),
];

export const scene: Scene = {
  ...newSession,
  storage: { "claude-ui.tabs": JSON.stringify(["new"]) },
  terminals: undefined,
  replies: {
    "session.list": (): ListResult => ({
      sessions: newSession.sessions.map((s) => s.info),
      projects: newSession.projects,
      recentProjects: [],
      assistant: { cwd: ASSISTANT },
      permissionModes: [...MODES],
      engines: [
        { engine: "claude", capabilities: ALL_CAPABILITIES, permissionModes: [...MODES] },
        { engine: "codex", capabilities: CODEX, permissionModes: CODEX_MODES },
      ],
    }),
    "models.list": (req: { engine?: unknown }) => ({ models: req.engine === "codex" ? MODELS : [{ value: "default", displayName: "Default (recommended)", description: "" }] }),
  },
  steps: async (page) => {
    await page.getByTestId("engine-chip").click();
    await page.getByRole("option", { name: /Codex/ }).click();
    await page.waitForTimeout(400);
    await page.getByTestId("session-model").click();
    await page.waitForTimeout(600);
  },
};
