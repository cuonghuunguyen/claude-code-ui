// Shared helpers of the session spec area: one State = one scene fixture + the Playwright steps that reach the screenshot.
import type { Page } from "@playwright/test";
import type { Part } from "@claude-ui/protocol";
import type { Scene } from "../../harness/scene.ts";
import { DEMO, DEMO_API, MIN, NOW, projects, session } from "../common.ts";

export type State = {
  scene: Scene;
  /** Steps after the app is ready, before the capture. Only selectors both builds share (data-testid, role, text). */
  steps?: (page: Page) => Promise<void>;
  /** 2 shots (light/dark desktop) instead of 4. */
  desktopOnly?: boolean;
  /** 2 shots (light/dark phone). */
  phoneOnly?: boolean;
  /** Extra mask selectors (reason in thresholds.ts, or a comment next to the state). */
  mask?: string[];
};

export const ID = "5d1c2a10-6f3e-4b7a-9a41-0c2b7e8f1a01";
export const OTHER = "a7e3b9c0-1d24-4f58-8c6a-3e9d5b7a2c02";

/** A scene with one open session (`parts`) and a second idle one in the sidebar. */
export function chat(parts: Part[], over: { title?: string; state?: "idle" | "running" | "needs_input" | "error"; storage?: Record<string, string>; replies?: Scene["replies"]; events?: Scene["events"]; id?: string } = {}): Scene {
  const id = over.id ?? ID;
  return {
    hash: `#${id}`,
    sessions: [
      session(id, { title: over.title ?? "Add coupon codes at checkout", state: over.state ?? "idle", lastActivity: NOW - 2 * MIN }, parts),
      session(OTHER, { title: "Fix the cart badge count", lastActivity: NOW - 180 * MIN }, [{ type: "user_text", id: "u", text: "Fix the badge.", images: [] }, { type: "assistant_text", id: "a", text: "Fixed.", streaming: false }]),
    ],
    projects,
    storage: { "claude-ui.tabs": JSON.stringify([id]), ...over.storage },
    replies: { "session.edits": { parts: [] }, "session.artifacts": { parts: [] }, "fs.search": { paths: ["src/checkout/cart.ts", "src/checkout/cart.test.ts", "src/checkout/coupons.ts", "src/components/ProductCard.tsx"] }, ...over.replies },
    ...(over.events && { events: over.events }),
  };
}

export { DEMO, DEMO_API, MIN, NOW };

export const promptBox = (page: Page) => page.locator('[data-testid="prompt-box"] textarea').first();

/** Wait for a short settle after a click (popup animation is disabled by the harness CSS). */
export const settle = (page: Page, ms = 300) => page.waitForTimeout(ms);

/** `scenes` export of a fixture file (harness/scenes.ts contract); the steps ride along on `scene.steps` for tools that read them. */
export const sceneOf = (states: Record<string, State>): Record<string, Scene> => Object.fromEntries(Object.entries(states).map(([k, v]) => [k, { ...v.scene, ...(v.steps && { steps: v.steps }) }]));

/** Click a toolbar control by test id; on a phone it sits in the session settings popup. */
export async function clickToolbar(page: Page, id: string): Promise<void> {
  const target = page.getByTestId(id).first();
  if (!(await target.isVisible())) await page.getByTestId("session-settings").first().click();
  await target.click();
}

/** Open quick open: the title bar button on a wide screen, the drawer entry on a phone. */
export async function openQuickOpen(page: Page): Promise<void> {
  const button = page.getByTestId("quick-open-button");
  if (await button.isVisible()) return button.click();
  await page.getByTestId("open-drawer").first().click();
  await page.getByTestId("drawer-quick-open").click();
}
