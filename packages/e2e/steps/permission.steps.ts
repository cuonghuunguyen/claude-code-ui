import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { TOOL_STATUS, TURN_MS, toolCard } from "../support/ui.ts";
import { Then, When } from "./fixtures.ts";

When("I allow the permission request", async ({ page }) => {
  await page.getByTestId("permission-panel").getByRole("button", { name: "Allow once" }).click({ timeout: TURN_MS });
});

When("I allow the permission request always", async ({ page }) => {
  await page.getByTestId("permission-panel").getByRole("button", { name: "Allow always" }).click({ timeout: TURN_MS });
});

// The panel covers the composer toolbar: its own Stop is the one the user has.
When("I stop the turn from the permission card", async ({ page }) => {
  await page.getByTestId("permission-stop").click({ timeout: TURN_MS });
});

When("I deny the permission request", async ({ page }) => {
  await page.getByTestId("permission-panel").getByRole("button", { name: "Deny" }).click({ timeout: TURN_MS });
});

Then("I see a permission request", async ({ page }) => {
  await expect(page.getByTestId("permission-panel")).toBeVisible({ timeout: TURN_MS });
});

Then("I see no permission request", async ({ page }) => {
  await expect(page.getByTestId("permission-panel")).toBeHidden();
});

Then("I see the auto mode note {string}", async ({ page }, text: string) => {
  await expect(page.locator('[data-testid="auto-mode-denial"]').filter({ hasText: text }).last()).toBeVisible({ timeout: TURN_MS });
});

// Auto mode shows a note on a denied call only (GH-1213): an allowed call looks like any other.
Then("the {string} tool call has no auto mode note", async ({ page }, text: string) => {
  await expect(toolCard(page, text)).toHaveAttribute("data-status", TOOL_STATUS.finished!, { timeout: TURN_MS });
  await expect(toolCard(page, text).locator('[data-testid^="auto-mode"]')).toHaveCount(0);
});

Then("the permission request is gone", async ({ page }) => {
  await expect(page.getByTestId("permission-panel")).toBeHidden();
});

Then("the {string} tool call is {word}", async ({ page }, text: string, outcome: string) => {
  const status = TOOL_STATUS[outcome];
  if (!status) throw new Error(`unknown tool call outcome "${outcome}"; use one of ${Object.keys(TOOL_STATUS).join(", ")}`);
  await expect(toolCard(page, text)).toHaveAttribute("data-status", status, { timeout: TURN_MS });
});


Then("the file {string} exists in the project", async ({ project }, name: string) => {
  await expect.poll(() => existsSync(join(project.path, name)), { timeout: 15_000 }).toBe(true);
});

Then("the file {string} does not exist in the project", async ({ project }, name: string) => {
  expect(existsSync(join(project.path, name))).toBe(false);
});
