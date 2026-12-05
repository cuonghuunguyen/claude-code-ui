// Shared fixture data for parity scenes: re-exports the docs demo data so React and Svelte render the same thing.
import type { Scene } from "../harness/scene.ts";

export { NOW, MIN, DEMO, DEMO_API, MODELS, MODES, session, userText, assistantText, toolCall, toolResult } from "../../../docs/site/shots/demo.ts";
import { DEMO, DEMO_API, NOW, MIN, session, userText, assistantText } from "../../../docs/site/shots/demo.ts";

export const projects = [DEMO, DEMO_API];

export const sessions = [
  session("5d1c2a10-6f3e-4b7a-9a41-0c2b7e8f1a01", { title: "Add coupon codes at checkout", lastActivity: NOW - 25 * MIN }, [userText("u", "Add coupon codes."), assistantText("a", "Done.")]),
  session("a7e3b9c0-1d24-4f58-8c6a-3e9d5b7a2c02", { title: "Fix the cart badge count", lastActivity: NOW - 180 * MIN }, [userText("u", "Fix the badge."), assistantText("a", "Fixed.")]),
];

/** Empty app: no sessions, new-session tab. */
export const empty: Scene = { hash: "#new", sessions: [], projects, storage: { "claude-ui.tabs": JSON.stringify(["new"]) } };

/** The scene registry contract (harness/scenes.ts): the shared `empty` scene. */
export const scenes: Record<string, Scene> = { empty };
