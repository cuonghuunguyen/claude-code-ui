// Permission and question request states.
import type { Part, Question } from "@claude-ui/protocol";
import { assistantText, DEMO, toolCall, toolResult, userText } from "../common.ts";
import { SOURCES } from "../../../../docs/site/shots/demo.ts";
import { chat, MIN, NOW, settle, type State, sceneOf } from "./types.ts";

const edit = { file_path: `${DEMO}/src/checkout/coupons.ts`, old_string: "export function applyCoupon(total: number, coupon?: Coupon) {\n  return total;\n}", new_string: "export function applyCoupon(total: number, coupon: Coupon | undefined, now = Date.now()) {\n  if (!coupon) return total;\n  if (coupon.expiresAt < now) throw new Error(`Coupon ${coupon.code} has expired`);\n  return Math.round(total * (1 - coupon.percent / 100));\n}" };
const bash = { command: "rm -rf node_modules && npm ci", description: "Reinstall dependencies" };

const perm = (tool: string, input: unknown): Part[] => [
  userText("u1", "Add coupon codes."),
  toolCall("t1", tool, input, "pending"),
  { type: "permission_request", id: "perm1", requestId: "perm1", toolUseId: "t1", tool, input, suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }], settled: false, at: NOW - MIN },
];

const ask = (questions: Question[]): Part[] => [
  userText("u1", "Add coupon codes."),
  assistantText("a1", "I need a decision before I continue."),
  toolCall("q1", "AskUserQuestion", { questions }, "pending"),
  { type: "question", id: "ask1", requestId: "ask1", toolUseId: "q1", questions, settled: false, at: NOW - MIN },
];

const single: Question = { question: "How should an expired code behave?", header: "Expiry", multiSelect: false, options: [{ label: "Show a message", description: "The form shows 'Coupon expired'." }, { label: "Ignore the code", description: "The total stays unchanged." }] };
const multi: Question = { question: "Which discount types do you need?", header: "Types", multiSelect: true, options: [{ label: "Percentage", description: "Percent off the total." }, { label: "Fixed amount", description: "A fixed amount off." }, { label: "Free shipping", description: "Shipping costs nothing." }] };
const typed: Question = { question: "What is the code prefix?", header: "Prefix", multiSelect: false, options: [], input: { type: "text", placeholder: "e.g. SPRING", maxLength: 12 } };

const stateNeeds = { state: "needs_input" as const };
void toolResult; void SOURCES;

export const states: Record<string, State> = {
  "session-request-permission-bash": { scene: chat(perm("Bash", bash), stateNeeds) },
  "session-request-permission-edit": { scene: chat(perm("Edit", edit), stateNeeds), steps: async (p) => { await settle(p, 1800); } },
  "session-request-question-single": { scene: chat(ask([single]), stateNeeds) },
  "session-request-question-multi": { scene: chat(ask([multi]), stateNeeds), steps: async (p) => { await p.getByRole("checkbox").first().click().catch(() => {}); await settle(p); } },
  "session-request-question-typed": { scene: chat(ask([typed]), stateNeeds) },
};

/** Contract of harness/scenes.ts: the scenes of this file by name. */
export const scenes = sceneOf(states);
