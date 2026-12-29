// The main screen: two projects with several sessions, a timeline with an edit and a test run, and the Changes panel with a diff.
import type { Page } from "@playwright/test";
import type { Scene } from "../scene.ts";
import { assistantText, DEMO, DEMO_API, DIFF_UNCOMMITTED, MIN, NOW, PANE_CHANGES, SOURCES, session, toolCall, toolResult, userText } from "../demo.ts";

export const ID = "5d1c2a10-6f3e-4b7a-9a41-0c2b7e8f1a01";
export const BADGE = "a7e3b9c0-1d24-4f58-8c6a-3e9d5b7a2c02";
export const API = "c3a5e7f9-4b26-4d8a-8f1c-5a2b7d9e4f04";

const cart = SOURCES["src/checkout/cart.ts"]!;
const file = `${DEMO}/src/checkout/cart.ts`;

export const sessions = [
  session(ID, { title: "Add coupon codes at checkout", lastActivity: NOW - 2 * MIN }, [
    userText("u1", "Let the cart total take a discount, never below zero. Add a test."),
    toolCall("t1", "Edit", { file_path: file, old_string: cart.before, new_string: cart.after }),
    { type: "tool_result", id: "t1:result", toolUseId: "t1", output: "The file src/checkout/cart.ts has been updated.", isError: false, original: cart.before },
    toolCall("t2", "Bash", { command: "npm test -- cart", description: "Run the cart tests" }),
    toolResult("t2", " ✓ src/checkout/cart.test.ts (2)\n   ✓ sums the items\n   ✓ never goes below zero\n\n      Tests  2 passed (2)"),
    assistantText("a3", "Done. `cartTotal` takes a discount and stops at zero; both tests pass."),
  ]),
  session(BADGE, { title: "Fix the cart badge count", state: "running", lastActivity: NOW - MIN }, [userText("u", "The cart badge shows 0 after a refresh."), assistantText("a", "Reading the stored cart first.")]),
  session("b2f4d6e8-3a15-4c79-9e0b-4f1a6c8d3e03", { title: "Write product page tests", lastActivity: NOW - 3 * 60 * MIN }, [userText("u", "Add tests for the product page."), assistantText("a", "Added 6 tests.")]),
  session(API, { title: "Add a health endpoint", cwd: DEMO_API, lastActivity: NOW - 40 * MIN }, [userText("u", "Add a /health endpoint."), assistantText("a", "Added `GET /health`.")]),
  session("d4b6f8a0-5c37-4e9b-9a2d-6b3c8e0f5a05", { title: "Upgrade the payment SDK", cwd: DEMO_API, lastActivity: NOW - 26 * 60 * MIN }, [userText("u", "Upgrade the payment SDK."), assistantText("a", "Upgraded.")]),
];

export const STORAGE = { "claude-ui.diffStyle": "unified", "claude-ui.diffMode": DIFF_UNCOMMITTED, "claude-ui.paneTabs": PANE_CHANGES, "claude-ui.tabs": JSON.stringify([ID, BADGE, API]) };

/** Moves the side panel's left edge by `steps` arrow presses (negative: narrower). */
export async function widen(page: Page, steps: number) {
  const sep = page.getByRole("separator", { name: "Resize side panel" });
  await sep.focus();
  for (let i = 0; i < Math.abs(steps); i++) await sep.press(steps > 0 ? "ArrowLeft" : "ArrowRight");
  await sep.blur();
}

/** Opens the edit card and the test run of the timeline, and drops the focus ring of the last step. */
export async function openCards(page: Page) {
  for (const text of ["cart.ts", "npm test -- cart"]) await page.getByTestId("tool-card").or(page.getByTestId("bash-card")).getByText(text).first().click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const main = (path: string) => [{ path, branch: "main", main: true }];
export const base: Scene = { hash: `#${ID}`, sessions, projects: [DEMO, DEMO_API], worktrees: { [DEMO]: main(DEMO), [DEMO_API]: main(DEMO_API) }, storage: STORAGE };

export const scene: Scene = {
  ...base,
  themes: ["light", "dark"],
  namesLight: true,
  steps: async (page) => {
    await widen(page, 1);
    await openCards(page);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(800);
  },
};
