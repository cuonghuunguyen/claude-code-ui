// @module-tag user-visible
import { flushSync, mount, tick, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import type { PermissionUpdate } from "@claude-ui/protocol";
import type { PermissionRequest } from "@web/store.ts";
import type { ViewerTarget } from "@web/viewer.ts";
import Host from "./permission-host.svelte";
import type { PermissionAnswer } from "./permission.types.ts";

const bash: PermissionUpdate = { type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm test:*" }], behavior: "allow", destination: "localSettings" };
const request = (over: Partial<PermissionRequest> = {}): PermissionRequest => ({
  type: "permission_request",
  id: "r1",
  requestId: "r1",
  toolUseId: "t1",
  tool: "Bash",
  input: { command: "npm test" },
  suggestions: [bash],
  settled: false,
  ...over,
});

let cleanup = () => {};
afterEach(() => cleanup());
async function render(props: Record<string, unknown>) {
  const target = document.body.appendChild(document.createElement("div"));
  const app = mount(Host, { target, props: props as never });
  cleanup = () => (unmount(app), target.remove());
  await tick();
  return target;
}
const labels = (el: HTMLElement) => [...el.querySelectorAll(".flex-wrap.justify-end button")].map((b) => b.textContent!.trim());

describe("PermissionPanel", () => {
  it("is bounded in height: the body scrolls and the Allow/Deny tray stays outside the scroller", async () => {
    const el = await render({ part: request() });
    const form = el.querySelector("form")!;
    expect(form.className).toContain("max-h-[60dvh]");
    const [body, tray] = [...form.children] as HTMLElement[];
    expect(body!.className).toMatch(/min-h-0.*overflow-y-auto/);
    expect(tray!.className).toContain("border-t");
    expect(tray!.querySelector("button")!.textContent!.trim()).toBe("Deny");
    expect(body!.querySelector("button")).toBeNull();
  });

  it("ExitPlanMode shows the plan as markdown with Claude Code's plan approval options", async () => {
    const accept: PermissionUpdate = { type: "setMode", mode: "acceptEdits", destination: "session" };
    const el = await render({ part: request({ tool: "ExitPlanMode", input: { plan: "## Plan\n\n1. edit **a.txt**" }, suggestions: [accept] }) });
    await tick();
    expect(el.textContent).toContain("Claude has written up a plan");
    expect(el.querySelector('[data-testid="plan"] h2')?.textContent).toBe("Plan");
    expect(el.textContent).toContain("Yes, and auto-accept edits");
    expect(el.textContent).toContain("Yes, manually approve edits");
    expect(el.textContent).toContain("No, keep planning");
    expect(el.innerHTML).not.toContain("&quot;plan&quot;");
  });

  it("a plan request with an empty input shows the plan the daemon attached with its popup button", async () => {
    const part = request({ tool: "ExitPlanMode", input: {}, plan: "## From the plan file", suggestions: [] });
    const el = await render({ part, viewer: () => {} });
    await tick();
    expect(el.textContent).toContain("Claude has written up a plan");
    expect(el.textContent).toContain("From the plan file");
    expect(el.querySelector('[data-testid="plan-open"]')).not.toBeNull();
  });

  it("the plan has an Open in viewer dialog button inside a session tab (ViewerContext), none outside it", async () => {
    const part = request({ tool: "ExitPlanMode", input: { plan: "## Plan" }, suggestions: [] });
    expect((await render({ part })).querySelector('[data-testid="plan-open"]')).toBeNull();
    cleanup();
    const opened: ViewerTarget[] = [];
    const el = await render({ part, viewer: (t: ViewerTarget) => opened.push(t) });
    flushSync(() => el.querySelector<HTMLButtonElement>('[data-testid="plan-open"]')!.click());
    expect(opened).toEqual([{ kind: "plan", plan: "## Plan" }]);
  });

  it("the plan permission panel shows Open in tab (44 px class on touch) and calls the context; none without provider", async () => {
    const part = request({ tool: "ExitPlanMode", input: { plan: "## Plan" }, suggestions: [] });
    expect((await render({ part })).querySelector('[data-testid="plan-open-tab"]')).toBeNull();
    cleanup();
    let n = 0;
    const el = await render({ part, planTab: () => n++ });
    const btn = el.querySelector<HTMLButtonElement>('[data-testid="plan-open-tab"]')!;
    expect(btn.className).toContain("pointer-coarse:size-11");
    flushSync(() => btn.click());
    expect(n).toBe(1);
  });

  it("is an OpenCode dock: Permission required, the SDK title, rule patterns; tray Deny · Allow always · Allow once; No with feedback", async () => {
    const dir: PermissionUpdate = { type: "addDirectories", directories: ["/work"], destination: "session" };
    const el = await render({ part: request({ title: "Claude wants to run npm test", suggestions: [bash, dir] }) });
    for (const s of ["Permission required", "Claude wants to run npm test", "npm test", "don't ask again for", "Bash(npm test:*), /work"]) expect(el.textContent).toContain(s);
    expect(labels(el)).toEqual(["Deny", "Allow always", "Allow once"]);
    expect(el.querySelector("input")!.getAttribute("placeholder")).toBe("No, and tell Claude what to do differently");
    cleanup();
    expect((await render({ part: request() })).textContent).toContain("Claude wants to use Bash");
  });

  it("in an OpenCode session the card names OpenCode, not Claude", async () => {
    const el = await render({ part: request(), engine: "opencode" });
    expect(el.textContent).toContain("OpenCode wants to use Bash");
    expect(el.querySelector("input")!.getAttribute("placeholder")).toBe("No, and tell OpenCode what to do differently");
    expect(el.innerHTML).not.toContain("Claude");
  });

  it("on the Focus page a high tier request says so and offers no Always allow; a low tier one words the rule as what Always allow saves", async () => {
    const high = await render({ part: request(), tier: "high" });
    expect(high.textContent).toContain("High tier · always asks");
    expect(high.querySelector('[data-testid="permission-rules"]')).toBeNull();
    expect(labels(high)).toEqual(["Deny", "Allow once"]);
    cleanup();
    const low = await render({ part: request(), tier: "low" });
    expect(low.textContent).not.toContain("High tier");
    expect(low.querySelector('[data-testid="permission-rules"]')!.textContent).toContain("Always allow saves:");
    expect(labels(low)).toEqual(["Deny", "Allow always", "Allow once"]);
    cleanup();
    const own = await render({ part: request() });
    expect(own.textContent).not.toContain("High tier");
    expect(labels(own)).toEqual(["Deny", "Allow always", "Allow once"]);
  });

  it("offers no Allow always without suggestions", async () => {
    const el = await render({ part: request({ suggestions: [] }) });
    expect(el.textContent).not.toContain("Allow always");
    expect(el.textContent).not.toContain("ask again");
  });

  it("Deny sends the trimmed feedback; Allow once sends no updatedInput for a tool without editable content", async () => {
    const answers: PermissionAnswer[] = [];
    const el = await render({ part: request(), onRespond: (a: PermissionAnswer) => answers.push(a) });
    const input = el.querySelector("input")!;
    input.value = "  use pnpm ";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync(() => el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
    flushSync(() => [...el.querySelectorAll("button")].find((b) => b.textContent!.trim() === "Allow once")!.click());
    expect(answers).toEqual([{ decision: "deny", message: "use pnpm" }, { decision: "allow", updatedInput: undefined }]);
  });
});

describe("edit before accept", () => {
  const edit = request({ tool: "Edit", input: { file_path: "/w/a.ts", old_string: "a", new_string: "b", replace_all: false }, suggestions: [] });
  const write = request({ tool: "Write", input: { file_path: "/w/b.ts", content: "x\n" }, suggestions: [] });

  it("shows an Edit content action for Edit and Write, no textarea; noEdit hides the action", async () => {
    for (const part of [edit, write]) {
      const el = await render({ part });
      expect(el.querySelector("textarea")).toBeNull();
      expect([...el.querySelectorAll("button[aria-pressed=false]")].some((b) => b.textContent!.includes("Edit content"))).toBe(true);
      cleanup();
    }
    const el = await render({ part: { ...edit, noEdit: true } });
    expect(el.textContent).not.toContain("Edit content");
  });

  it("Edit content swaps the diff for the editable content; Show diff swaps back and keeps the draft", async () => {
    let answer: PermissionAnswer | undefined;
    const el = await render({ part: write, onRespond: (a: PermissionAnswer) => (answer = a) });
    const toggle = () => [...el.querySelectorAll("button")].find((b) => b.getAttribute("aria-pressed") !== null)!;
    flushSync(() => toggle().click());
    const area = el.querySelector<HTMLTextAreaElement>('textarea[aria-label="Proposed new content"]')!;
    expect(area.value).toBe("x\n");
    area.value = "y\n";
    flushSync(() => area.dispatchEvent(new Event("input", { bubbles: true })));
    expect(toggle().textContent!.trim()).toBe("Show diff");
    flushSync(() => toggle().click());
    expect(el.querySelector("textarea")).toBeNull();
    flushSync(() => [...el.querySelectorAll("button")].find((b) => b.textContent!.trim() === "Allow once")!.click());
    expect(answer).toEqual({ decision: "allow", updatedInput: { file_path: "/w/b.ts", content: "y\n" } });
  });

  it("has no editable field for other tools", async () => {
    expect((await render({ part: request() })).querySelector("textarea")).toBeNull();
  });
});

describe("card details (GH-1451)", () => {
  it("shows the rows as plain text instead of the raw input; Allow once sends no updatedInput", async () => {
    const answers: PermissionAnswer[] = [];
    const details = [
      { label: "Schedule", value: "Weekdays, 09:00 (Europe/Prague)" },
      { label: "Prompt", value: "<b>triage</b> new issues" },
    ];
    const el = await render({ part: request({ tool: "mcp__assistant__schedule_create", input: { expr: "0 9 * * 1-5" }, details, suggestions: [] }), onRespond: (a: PermissionAnswer) => answers.push(a) });
    const dl = el.querySelector('[data-testid="permission-details"]')!;
    expect([...dl.querySelectorAll("dt")].map((n) => n.textContent)).toEqual(["Schedule", "Prompt"]);
    expect([...dl.querySelectorAll("dd")].map((n) => n.textContent)).toEqual(["Weekdays, 09:00 (Europe/Prague)", "<b>triage</b> new issues"]);
    expect(dl.querySelector("b")).toBeNull();
    expect(el.textContent).not.toContain("0 9 * * 1-5");
    [...el.querySelectorAll<HTMLButtonElement>(".flex-wrap.justify-end button")].find((b) => b.textContent!.trim() === "Allow once")!.click();
    flushSync();
    expect(answers).toHaveLength(1);
    expect((answers[0] as { updatedInput?: unknown }).updatedInput).toBeUndefined();
  });
});

describe("batch card (GH-1288)", () => {
  const rows = [{ id: "a", label: "Fix login" }, { id: "b", label: "Docs" }, { id: "c", label: "API" }];
  const batch = (over: Partial<PermissionRequest> = {}) =>
    request({ tool: "mcp__assistant__session_send", input: { sessionIds: ["a", "b", "c"], text: "go" }, title: "Send to 3 sessions: go", batch: { key: "sessionIds", rows }, suggestions: [], ...over });
  const boxes = (el: HTMLElement) => [...el.querySelectorAll<HTMLInputElement>('[data-testid="permission-batch-row"]')];
  const click = (el: HTMLElement, label: string) => flushSync(() => [...el.querySelectorAll("button")].find((b) => b.textContent!.trim() === label)!.click());

  it("lists a ticked row per item instead of the raw input; Allow once with every row sends no updatedInput", async () => {
    const answers: PermissionAnswer[] = [];
    const el = await render({ part: batch(), onRespond: (a: PermissionAnswer) => answers.push(a) });
    expect(boxes(el).map((b) => b.checked)).toEqual([true, true, true]);
    expect(el.querySelector("pre")).toBeNull();
    expect(el.textContent).toContain("Fix login");
    click(el, "Allow once");
    expect(answers).toEqual([{ decision: "allow", updatedInput: undefined }]);
  });

  it("unticked rows are dropped from the input and named in unticked", async () => {
    const answers: PermissionAnswer[] = [];
    const el = await render({ part: batch(), onRespond: (a: PermissionAnswer) => answers.push(a) });
    flushSync(() => boxes(el)[1]!.click());
    expect(el.querySelector('[data-testid="permission-batch-count"]')!.textContent).toBe("2 of 3 selected");
    click(el, "Allow once");
    expect(answers).toEqual([{ decision: "allow", updatedInput: { sessionIds: ["a", "c"], text: "go", unticked: ["b"] } }]);
  });

  it("the card's token goes back with the unticked rows, so the daemon knows the user set them", async () => {
    const answers: PermissionAnswer[] = [];
    const part = batch({ batch: { key: "sessionIds", rows, token: "tok" } });
    const el = await render({ part, onRespond: (a: PermissionAnswer) => answers.push(a) });
    flushSync(() => boxes(el)[2]!.click());
    click(el, "Allow once");
    expect(answers).toEqual([{ decision: "allow", updatedInput: { sessionIds: ["a", "b"], text: "go", unticked: ["c"], untickedToken: "tok" } }]);
  });

  it("with no row ticked only Deny is possible", async () => {
    const el = await render({ part: batch({ suggestions: [bash] }) });
    for (const b of boxes(el)) flushSync(() => b.click());
    const allow = [...el.querySelectorAll("button")].filter((b) => ["Allow once", "Allow always"].includes(b.textContent!.trim()));
    expect(allow.length).toBe(2);
    expect(allow.every((b) => b.disabled)).toBe(true);
    expect([...el.querySelectorAll("button")].find((b) => b.textContent!.trim() === "Deny")!.disabled).toBe(false);
  });

  it("the messages form shows each text and drops the unticked message", async () => {
    const answers: PermissionAnswer[] = [];
    const messages = [{ sessionId: "a", text: "one" }, { sessionId: "b", text: "two" }];
    const part = batch({ input: { messages }, batch: { key: "messages", rows: [{ id: "a", label: "Fix login", detail: "one" }, { id: "b", label: "Docs", detail: "two" }] } });
    const el = await render({ part, onRespond: (a: PermissionAnswer) => answers.push(a) });
    expect(el.textContent).toContain("two");
    flushSync(() => boxes(el)[0]!.click());
    click(el, "Allow once");
    expect(answers).toEqual([{ decision: "allow", updatedInput: { messages: [messages[1]], unticked: ["a"] } }]);
  });
});
