// Deterministic widening of the side panel: every key press waits until the width changed (widenSide can drop presses while the layout settles).
import type { Page } from "@playwright/test";

export async function widenSteady(page: Page): Promise<void> {
  const sep = page.getByRole("separator", { name: "Resize side panel" });
  if (!(await sep.isVisible().catch(() => false))) return;
  await sep.focus();
  for (let i = 0; i < 9; i++) {
    const before = await sep.getAttribute("aria-valuenow");
    await sep.press("ArrowLeft");
    await page.waitForFunction(([b]) => document.querySelector('[role="separator"][aria-label="Resize side panel"]')?.getAttribute("aria-valuenow") !== b, [before], { timeout: 3000 }).catch(() => {});
  }
}

/** Waits for every running CSS/Web animation (dialog and menu fades, panel slides) to finish, then two frames. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  });
}
