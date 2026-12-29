// The Assistant bubble open over a session.
import type { Scene } from "../scene.ts";
import { assistantText, ASSISTANT, MIN, NOW, session, userText } from "../demo.ts";
import { base } from "./workspace.ts";

const HELPER = "e5c7a9b1-6d48-4fac-8b3e-7c4d9f1a6b06";

export const scene: Scene = {
  ...base,
  sessions: [
    ...base.sessions,
    session(HELPER, { title: "Which sessions are working?", cwd: ASSISTANT, assistant: true, lastActivity: NOW - MIN }, [
      userText("u1", "Which sessions are working right now?"),
      assistantText("a1", "One session is working:\n\n- **Fix the cart badge count** (demo-shop), started reading the stored cart.\n\nI can tell you when it finishes."),
    ]),
  ],
  replies: {
    // The Assistant's folder is no git repository.
    "git.status": (req: { cwd?: unknown; sessionId?: unknown }) => ({ status: req.cwd === ASSISTANT || req.sessionId === HELPER ? null : { branch: "feature/checkout", added: 12, removed: 3 } }),
  },
  steps: async (page) => {
    await page.getByTestId("assistant-bubble").click();
    await page.getByText("I can tell you when it finishes.").waitFor();
    await page.waitForTimeout(600);
  },
};
