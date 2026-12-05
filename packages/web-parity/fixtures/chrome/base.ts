// Shared builders of the chrome scenes: sessions, the shot descriptor and the storage a scene seeds.
import type { Page } from "@playwright/test";
import type { Scene } from "../../harness/scene.ts";
import { assistantText, DEMO, DEMO_API, MIN, NOW, session, userText } from "../common.ts";

export type Shot = {
  /** Scene name and PNG name prefix. */
  name: string;
  scene: Scene;
  /** Default: both viewports. */
  viewports?: ("desktop" | "phone")[];
  /** Playwright steps after the scene is ready, before the capture. */
  steps?: (page: Page) => Promise<void>;
  mask?: string[];
  thresholdKey?: string;
};

export const ids = {
  coupon: "5d1c2a10-6f3e-4b7a-9a41-0c2b7e8f1a01",
  badge: "a7e3b9c0-1d24-4f58-8c6a-3e9d5b7a2c02",
  tests: "b2f4d6e8-3a15-4c79-9e0b-4f1a6c8d3e03",
  sdk: "c3a5e7f9-4b26-4d8a-8f1c-5a2b7d9e4f04",
  keys: "d4b6f8a0-5c37-4e9b-9a2d-6b3c8e0f5a05",
  old: "e5c7a9b1-6d48-4fac-8b3e-7c4d9f1a6b06",
  search: "f6d8b0c2-7e59-4abd-9c4f-8d5eaa2b7c07",
};

type Over = { cwd?: string; state?: "running" | "needs_input" | "idle"; archived?: boolean };
export const done = (id: string, title: string, ago: number, over: Over = {}) =>
  session(id, { title, lastActivity: NOW - ago, ...over }, [userText("u", `${title}.`), assistantText("a", "Done.")]);

/** Seven sessions over two projects and four days. */
export const sessions = [
  done(ids.coupon, "Add coupon codes at checkout", 2 * MIN),
  done(ids.badge, "Fix the cart badge count", 25 * MIN, { state: "running" }),
  done(ids.tests, "Write product page tests", 3 * 60 * MIN),
  done(ids.sdk, "Upgrade the payment SDK", 26 * 60 * MIN, { cwd: DEMO_API }),
  done(ids.keys, "Rotate the API keys", 2 * 24 * 60 * MIN, { cwd: DEMO_API }),
  done(ids.old, "Migrate the old orders table", 5 * 24 * 60 * MIN, { archived: true }),
  done(ids.search, "Speed up product search", 40 * MIN, { state: "needs_input" }),
];

export const tabsOf = (list: { info: { id: string } }[]) => ({ "claude-ui.tabs": JSON.stringify(list.map((s) => s.info.id)) });

/** The base chrome scene: both projects, the five most recent sessions as tabs, the first one open. */
export const base = (over: Partial<Scene> = {}): Scene => ({
  hash: `#${ids.coupon}`,
  sessions,
  projects: [DEMO, DEMO_API],
  ...over,
  storage: { ...tabsOf(sessions.slice(0, 5)), ...over.storage },
});

/** Sidebar on phone is a drawer (off-screen but "visible" to Playwright): open it with its button. A no-op on desktop, where the button is hidden. */
export async function openSidebar(page: Page) {
  const drawer = page.getByTestId("open-drawer");
  if (!(await drawer.isVisible())) return;
  await drawer.click();
  await page.waitForTimeout(300);
}
