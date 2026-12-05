// Shared builders of the workspace spec area: one demo session, a scene with the side panel on a given pane, a state record.
import type { Page } from "@playwright/test";
import type { Scene } from "../../harness/scene.ts";
import { assistantText, DEMO, DEMO_API, MIN, NOW, projects, session, userText } from "../common.ts";

export const ID = "5d1c2a10-6f3e-4b7a-9a41-0c2b7e8f1a01";

/** One state of the spec: the scene, the steps after ready, and the variants it is shot in. */
export type WsState = {
  /** Scene name = PNG prefix. Always starts with `ws-`. */
  name: string;
  scene: Scene;
  /** Playwright steps after ready, before the capture; only role/text/data-testid selectors. */
  steps?: (page: Page) => Promise<void>;
  /** Shot only on desktop (2 PNGs instead of 4). */
  desktopOnly?: boolean;
};

export const demoSessions = () => [
  session(ID, { title: "Add coupon codes at checkout", lastActivity: NOW - 4 * MIN }, [userText("u1", "Where is the cart total computed?"), assistantText("a1", "In `src/checkout/cart.ts`.")]),
  session("a7e3b9c0-1d24-4f58-8c6a-3e9d5b7a2c02", { title: "Fix the cart badge count", lastActivity: NOW - 180 * MIN }, [userText("u", "Fix the badge."), assistantText("a", "Fixed.")]),
];

/** The demo session open with the side panel on `pane`; extra storage and scene fields override. */
export function wsScene(pane: "files" | "changes" | "graph" | string, over: Partial<Scene> = {}, storage: Record<string, string> = {}): Scene {
  return {
    hash: `#${ID}`,
    sessions: demoSessions(),
    projects: [DEMO, DEMO_API],
    ...over,
    storage: { "claude-ui.tabs": JSON.stringify([ID]), "claude-ui.paneTabs": JSON.stringify({ side: pane }), ...storage, ...over.storage },
  };
}

/** Widens the side panel (the tree sits beside the editor from 672px); on phone the panel is a full-width tab and this does nothing. */
export async function widenSide(page: Page): Promise<void> {
  const sep = page.getByRole("separator", { name: "Resize side panel" });
  if (!(await sep.isVisible().catch(() => false))) return;
  await sep.focus();
  // Every key press waits until the width changed: presses are dropped while the layout settles.
  for (let i = 0; i < 9; i++) {
    const before = await sep.getAttribute("aria-valuenow");
    await sep.press("ArrowLeft");
    await page.waitForFunction(([b]) => document.querySelector('[role="separator"][aria-label="Resize side panel"]')?.getAttribute("aria-valuenow") !== b, [before], { timeout: 3000 }).catch(() => {});
  }
}

/** The `scenes` export of a fixture file (README "Fixture contract") from its states. */
export const sceneMap = (states: WsState[]): Record<string, Scene> => Object.fromEntries(states.map((s) => [s.name, s.scene]));

/** Phone shows the panes as a strip of tabs under the tab bar: select `pane` there. Desktop already shows the pane (storage). */
export async function openPane(page: Page, pane: string): Promise<void> {
  if ((page.viewportSize()?.width ?? 1440) >= 640) return;
  // A hidden copy of the strip sits in the side panel (data-pane-tab); the page strip comes first in the DOM.
  await page.locator(`[data-testid="pane-${pane}"]:not([data-pane-tab])`).click();
}
