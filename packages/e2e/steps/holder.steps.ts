// The CLI holder (docs/spec.md "CLI holder"): a turn of the fake CLI survives a daemon crash; the restarted daemon reattaches to the same CLI.
import { expect } from "@playwright/test";
import { heldClis } from "../support/daemon.ts";
import { RECONNECT_MS, waitConnected } from "../support/ui.ts";
import { Then, When } from "./fixtures.ts";
import { fakeRun } from "./focus.steps.ts";

/** The CLI pid the holder reported before the crash, per scenario. */
let before: number | undefined;

const onlyCli = async () => {
  const run = fakeRun();
  if (!run) throw new Error("no fake CLI daemon in this scenario");
  let clis: Awaited<ReturnType<typeof heldClis>> = [];
  await expect.poll(async () => (clis = await heldClis(run.daemon.configDir)).length, { timeout: 10_000 }).toBe(1);
  return clis[0]!;
};

When("the daemon crashes and starts again", async ({ page }) => {
  const run = fakeRun()!;
  before = (await onlyCli()).pid;
  const status = page.getByTestId("connection-status").first();
  const lost = expect(status).not.toHaveText(/^\s*connected\s*$/, { timeout: RECONNECT_MS });
  const [crashed, seen] = await Promise.allSettled([run.daemon.crash(), lost]);
  if (crashed.status === "rejected") throw crashed.reason;
  if (seen.status === "rejected") throw seen.reason;
  await waitConnected(page);
});

Then("the turn is still running", async ({ page }) => {
  // The composer's Stop button shows while a turn runs.
  await expect(page.getByTestId("toolbar-stop")).toBeVisible({ timeout: 15_000 });
});

Then("the same CLI process runs the session", async () => {
  expect(before).toBeGreaterThan(0);
  expect((await onlyCli()).pid).toBe(before);
});
