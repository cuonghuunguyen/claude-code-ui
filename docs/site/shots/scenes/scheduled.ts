// The Scheduled page: three tasks, the first selected with its run history.
import type { ScheduledRun, ScheduledTaskRow, ScheduleHistoryResult, ScheduleListResult } from "@claude-ui/protocol";
import type { Scene } from "../scene.ts";
import { DEMO, DEMO_API, MIN, NOW } from "../demo.ts";
import { base, BADGE, ID } from "./workspace.ts";

const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const run = (id: string, ago: number, over: Partial<ScheduledRun> = {}): ScheduledRun => ({ id, due: NOW - ago, at: NOW - ago, trigger: "schedule", outcome: "finished", startedAt: NOW - ago, endedAt: NOW - ago + 3 * MIN, sessionId: ID, cwd: DEMO, ...over });
const RUNS = [
  run("r1", 90 * MIN),
  run("r2", DAY + 90 * MIN, { outcome: "nothing_to_report", sessionId: BADGE }),
  run("r3", 2 * DAY + 90 * MIN, { trigger: "catchup", reason: { code: "asleep", message: "The computer was asleep at the set time." } }),
  run("r4", 3 * DAY + 90 * MIN, { outcome: "failed", reason: { code: "start_failed", message: "The test server did not start." } }),
];
const task = (over: Partial<ScheduledTaskRow> & Pick<ScheduledTaskRow, "id" | "name" | "prompt" | "schedule">): ScheduledTaskRow => ({ cwd: DEMO, target: { kind: "main" }, timeZone: "UTC", enabled: true, createdAt: NOW - 20 * DAY, updatedAt: NOW - 20 * DAY, from: NOW - 20 * DAY, nextRuns: [], ...over });
const tasks = [
  task({ id: "triage", name: "Triage new issues", prompt: "Read the issues opened since yesterday and label them.", schedule: { kind: "cron", expr: "0 9 * * 1-5" }, nextRuns: [NOW + 22 * HOUR + 30 * MIN, NOW + 2 * DAY - 90 * MIN], last: RUNS[0]! }),
  task({ id: "deps", name: "Check dependencies", prompt: "List outdated packages and their breaking changes.", cwd: DEMO_API, target: { kind: "worktree" }, schedule: { kind: "cron", expr: "0 8 * * 1" }, nextRuns: [NOW + 4 * DAY - 150 * MIN], last: run("d1", 3 * DAY + 150 * MIN, { cwd: DEMO_API }) }),
  task({ id: "notes", name: "Release notes", prompt: "Write the release notes from the merged branches.", schedule: { kind: "manual" } }),
];

export const scene: Scene = {
  ...base,
  storage: { "claude-ui.tabs": JSON.stringify([ID]), "claude-ui.sidePanelHidden": "1" },
  replies: {
    "schedule.list": { tasks, features: ["checkCommand", "permissionTimeout", "sessionTarget", "endTime", "notify"] } satisfies ScheduleListResult,
    "schedule.history": { runs: RUNS } satisfies ScheduleHistoryResult,
  },
  steps: async (page) => {
    await page.getByRole("button", { name: "Scheduled", exact: true }).click();
    await page.getByTestId("scheduled-row").first().waitFor();
    await page.waitForTimeout(600);
  },
};
