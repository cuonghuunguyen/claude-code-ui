// The Open project dialog with recent projects.
import type { ListResult } from "@claude-ui/protocol";
import type { Scene } from "../scene.ts";
import { ASSISTANT, DEMO, DEMO_API, MIN, NOW, MODES } from "../demo.ts";
import { base } from "./workspace.ts";

const recent = (name: string, sessionCount: number, ago: number) => ({ cwd: `/home/demo/${name}`, sessionCount, lastActivity: NOW - ago });

export const scene: Scene = {
  ...base,
  replies: {
    "fs.list": { entries: ["demo-api", "demo-docs", "demo-mobile", "demo-shop"].map((name) => ({ name, path: `/home/demo/${name}`, isDir: true })) },
    "session.list": (): ListResult => ({
      sessions: base.sessions.map((s) => s.info),
      projects: [DEMO, DEMO_API],
      recentProjects: [recent("demo-mobile", 3, 3 * 60 * MIN), recent("demo-docs", 1, 2 * 24 * 60 * MIN)],
      permissionModes: [...MODES],
      assistant: { cwd: ASSISTANT },
    }),
  },
  steps: async (page) => {
    await page.getByTestId("open-project").click();
    await page.getByText("3 sessions").waitFor();
    await page.waitForTimeout(600);
  },
};
