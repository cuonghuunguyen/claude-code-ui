// Composer states: prompt box, popups, chips, meters, status bar, continue dock.
import type { Part, PlanUsage } from "@claude-ui/protocol";
import { assistantText, userText } from "../common.ts";
import { chat, MIN, NOW, clickToolbar, openQuickOpen, promptBox, settle, type State, sceneOf } from "./types.ts";

const BASE: Part[] = [userText("u1", "Add coupon codes."), assistantText("a1", "Done: `applyCoupon` is in `coupons.ts`.")];
const commands: Part = { type: "commands", id: "commands", commands: [
  { name: "compact", description: "Clear history but keep a summary", argumentHint: "" },
  { name: "review", description: "Review a pull request", argumentHint: "[pr]" },
  { name: "init", description: "Create a CLAUDE.md file", argumentHint: "" },
  { name: "cost", description: "Show the token cost of the session", argumentHint: "" },
] };
const context: Part = { type: "context_usage", id: "context_usage", usage: { totalTokens: 84_000, maxTokens: 200_000, percentage: 42, categories: [{ name: "System prompt", tokens: 6_000, kind: "used" }, { name: "Tools", tokens: 12_000, kind: "used" }, { name: "Messages", tokens: 66_000, kind: "used" }, { name: "Free space", tokens: 71_000, kind: "free" }, { name: "Autocompact buffer", tokens: 45_000, kind: "buffer" }] } };
const plan: PlanUsage = { plan: "max", status: "allowed", windows: [{ kind: "session", label: "Current session", percent: 55, resetsAt: NOW + 125 * MIN, severity: "normal", active: true }, { kind: "weekly_all", label: "Current week (all models)", percent: 44, resetsAt: NOW + 3 * 24 * 60 * MIN, severity: "normal", active: false }] };
const bg = (id: string, command: string): Part => ({ type: "tool_call", id, toolUseId: id, tool: "Bash", input: { command, description: command, run_in_background: true }, status: "running", shell: "background", startedAt: NOW - 8 * MIN });

const type = (text: string) => async (p: import("@playwright/test").Page) => { const box = promptBox(p); await box.click(); await box.pressSequentially(text, { delay: 0 }); await settle(p, 600); };

export const states: Record<string, State> = {
  "session-composer-empty": { scene: chat(BASE) },
  "session-composer-multiline": { scene: chat(BASE), steps: async (p) => { await promptBox(p).fill("Add a coupon field to the checkout form.\nIt shows the new total after a valid code.\nAn expired code shows its message."); await settle(p); } },
  "session-composer-mention": { scene: chat([...BASE, commands]), steps: type("Look at @src/ch") },
  "session-composer-palette": { scene: chat([...BASE, commands]), steps: type("/") },
  "session-composer-quick-open": { scene: chat(BASE), steps: async (p) => { await openQuickOpen(p); await p.getByTestId("quick-open-input").fill("cart"); await settle(p, 600); } },
  "session-composer-pasted-chip": {
    scene: chat(BASE),
    steps: async (p) => {
      await promptBox(p).click();
      await promptBox(p).evaluate((el) => { const dt = new DataTransfer(); dt.setData("text/plain", Array.from({ length: 40 }, (_, i) => `line ${i + 1} of the pasted log`).join("\n")); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); });
      await settle(p, 600);
    },
  },
  "session-composer-queue-chips": { scene: chat([...BASE, { type: "prompt_queue", id: "prompt_queue", items: [{ id: "q1", text: "Then add a test for the expired code", imageCount: 0 }, { id: "q2", text: "Update the README", imageCount: 1 }] }], { state: "running" }) },
  "session-composer-model-chooser": { scene: chat(BASE), steps: async (p) => { await clickToolbar(p, "session-model"); await settle(p); } },
  "session-composer-context-meter": { scene: chat([...BASE, context]), steps: async (p) => { await p.getByTestId("context-meter").first().click(); await settle(p); } },
  "session-composer-plan-meter": { scene: chat(BASE, { events: [{ type: "plan_usage", usage: plan }] }), steps: async (p) => { await p.getByTestId("plan-meter").first().click(); await settle(p); } },
  "session-composer-status-bar": { scene: chat([...BASE, bg("bg1", "npm run dev"), bg("bg2", "npm run test -- --watch")]) },
  "session-composer-continue-dock": { scene: chat([...BASE, { type: "limit_stop", id: "limit_stop", stopped: true, resetsAt: NOW + 90 * MIN }, { type: "auto_continue", id: "auto_continue", at: NOW + 90 * MIN }]) },
  "session-composer-markdown-toolbar": { scene: chat(BASE), steps: async (p) => { await promptBox(p).fill("Make this bold"); await p.getByTestId("format-bold").focus(); await settle(p); } },
};

/** Contract of harness/scenes.ts: the scenes of this file by name. */
export const scenes = sceneOf(states);
