// Tool card states.
import type { Part } from "@claude-ui/protocol";
import { assistantText, DEMO, toolCall, toolResult, userText } from "../common.ts";
import { SOURCES } from "../../../../docs/site/shots/demo.ts";
import { chat, MIN, NOW, settle, type State, sceneOf } from "./types.ts";

const f = (rel: string) => `${DEMO}/${rel}`;
const CART = "export function cartTotal(items: CartItem[]) {\n  return items.reduce((sum, i) => sum + i.price * i.qty, 0);\n}\n";
const editInput = { file_path: f("src/checkout/cart.ts"), old_string: "export function cartTotal(items: CartItem[]) {\n  return items.reduce((sum, i) => sum + i.price * i.qty, 0);\n}", new_string: "export function cartTotal(items: CartItem[], discount = 0) {\n  const sum = items.reduce((total, i) => total + i.price * i.qty, 0);\n  return Math.max(0, sum - discount);\n}" };
const diffWait = async (p: import("@playwright/test").Page) => { await p.getByTestId("tool-card").first().click({ timeout: 3000 }).catch(() => {}); await settle(p, 1800); };

const withUser = (parts: Part[]) => [userText("u1", "Work on the checkout."), ...parts];

const TODOS: Part[] = [
  toolCall("td1", "TodoWrite", { todos: [] }),
  toolResult("td1", "Todos have been modified successfully."),
  { type: "todo_update", id: "td1:todos", items: [{ content: "Read the cart code", status: "completed" }, { content: "Add applyCoupon", status: "in_progress", activeForm: "Adding applyCoupon" }, { content: "Write the tests", status: "pending" }] },
];

const PLAN = "## Plan\n\n1. Add `applyCoupon` to `coupons.ts`.\n2. Show the discount in the checkout form.\n3. Cover the expiry rule with a test.";
const planInput = { plan: PLAN };

export const states: Record<string, State> = {
  "session-tool-read": { scene: chat(withUser([toolCall("t1", "Read", { file_path: f("src/checkout/cart.ts") }), toolResult("t1", CART), assistantText("a1", "The total sums price times quantity.")])), steps: async (p) => { await p.getByTestId("tool-card").first().click({ timeout: 3000 }).catch(() => {}); await settle(p); } },
  "session-tool-edit-diff": {
    scene: chat(withUser([toolCall("t1", "Edit", editInput), { type: "tool_result", id: "t1:result", toolUseId: "t1", output: "The file src/checkout/cart.ts has been updated.", isError: false, original: SOURCES["src/checkout/cart.ts"]!.before }, assistantText("a1", "Added the discount parameter.")])),
    steps: diffWait,
  },
  "session-tool-write": {
    scene: chat(withUser([toolCall("t1", "Write", { file_path: f("src/checkout/coupons.ts"), content: SOURCES["src/checkout/coupons.ts"]!.after }), { type: "tool_result", id: "t1:result", toolUseId: "t1", output: "File created successfully at: src/checkout/coupons.ts", isError: false, original: null }, assistantText("a1", "Created the coupon module.")])),
    steps: diffWait,
  },
  "session-tool-bash-running": { scene: chat(withUser([toolCall("t1", "Bash", { command: "npm test -- --run", description: "Run the tests" }, "running")]), { state: "running" }) },
  "session-tool-bash-done": { scene: chat(withUser([toolCall("t1", "Bash", { command: "npm test -- --run", description: "Run the tests" }), toolResult("t1", "Test Files  3 passed (3)\n     Tests  14 passed (14)\n  Duration  2.31s"), assistantText("a1", "All 14 tests pass.")])) },
  "session-tool-bash-error": { scene: chat(withUser([{ type: "tool_call", id: "t1", toolUseId: "t1", tool: "Bash", input: { command: "npm run build", description: "Build" }, status: "error" }, { type: "tool_result", id: "t1:result", toolUseId: "t1", output: "src/checkout/cart.ts(2,10): error TS2304: Cannot find name 'CartItem'.\nExit code 2", isError: true }, assistantText("a1", "The build fails on a missing type.")])) },
  "session-tool-grep": { scene: chat(withUser([toolCall("t1", "Grep", { pattern: "cartTotal", path: f("src") }), toolResult("t1", "src/checkout/cart.ts\nsrc/checkout/cart.test.ts\nsrc/pages/Product.tsx"), assistantText("a1", "Three files use `cartTotal`.")])) },
  "session-tool-context-collapsed": { scene: chat(withUser([toolCall("t1", "Read", { file_path: f("src/checkout/cart.ts") }), toolResult("t1", CART), toolCall("t2", "Grep", { pattern: "coupon", path: f("src") }), toolResult("t2", "No matches found"), toolCall("t3", "Glob", { pattern: "src/**/*.ts" }), toolResult("t3", "src/checkout/cart.ts\nsrc/checkout/cart.test.ts"), assistantText("a1", "No coupon code exists yet.")])) },
  "session-tool-context-expanded": {
    scene: chat(withUser([toolCall("t1", "Read", { file_path: f("src/checkout/cart.ts") }), toolResult("t1", CART), toolCall("t2", "Grep", { pattern: "coupon", path: f("src") }), toolResult("t2", "No matches found"), toolCall("t3", "Glob", { pattern: "src/**/*.ts" }), toolResult("t3", "src/checkout/cart.ts\nsrc/checkout/cart.test.ts"), assistantText("a1", "No coupon code exists yet.")])),
    steps: async (p) => { await p.getByTestId("context-group").first().click(); await settle(p); },
  },
  "session-tool-subagent": {
    scene: chat(withUser([
      { type: "subagent", id: "s1", toolUseId: "s1", description: "Review the checkout tests", status: "done", startedAt: NOW - 4 * MIN, endedAt: NOW - 3 * MIN, agentType: "general-purpose" },
      { type: "tool_call", id: "s1c1", toolUseId: "s1c1", tool: "Read", input: { file_path: f("src/checkout/cart.test.ts") }, status: "done", parentId: "s1" },
      { type: "tool_result", id: "s1c1:result", toolUseId: "s1c1", output: "test('sums', () => {})", isError: false, parentId: "s1" },
      toolResult("s1", "The tests cover the sum but not the discount."),
      assistantText("a1", "The subagent found a gap in the tests."),
    ])),
  },
  "session-tool-todo-dock": { scene: chat(withUser([...TODOS, assistantText("a1", "Working through the list.")]), { state: "running" }) },
  "session-tool-plan-pane": {
    scene: chat(withUser([toolCall("pl1", "ExitPlanMode", planInput, "pending"), { type: "permission_request", id: "pr1", requestId: "pr1", toolUseId: "pl1", tool: "ExitPlanMode", input: planInput, plan: PLAN, suggestions: [], settled: false, at: NOW - MIN }]), { state: "needs_input" }),
    steps: async (p) => { await p.getByTestId("plan-open").first().click({ timeout: 3000 }).catch(() => {}); await settle(p, 800); },
  },
  "session-tool-background-shell": {
    scene: chat(withUser([{ type: "tool_call", id: "bg1", toolUseId: "bg1", tool: "Bash", input: { command: "npm run dev", description: "Start the dev server", run_in_background: true }, status: "running", shell: "background", startedAt: NOW - 5 * MIN }, assistantText("a1", "The dev server runs in the background.")])),
  },
};

/** Contract of harness/scenes.ts: the scenes of this file by name. */
export const scenes = sceneOf(states);
