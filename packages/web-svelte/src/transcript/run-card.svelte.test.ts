// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Host from "./run-card-host.svelte";

let app: Record<string, unknown> | undefined;
// The expand state outlives a remount (useExpanded), so each test gets its own id.
let n = 0;
beforeEach(() => n++);
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});
const props = (over: Record<string, unknown> = {}) => ({
  id: `run-${n}`,
  label: "Inline task",
  summary: "Find the callers of foo",
  status: "done",
  model: "haiku",
  usage: { input: 1200, output: 300, cacheRead: 500, cacheWrite: 0 },
  turns: { used: 3, max: 10 },
  filesChanged: [],
  stepCount: 2,
  ...over,
});
const render = (over: Record<string, unknown> = {}) => {
  if (app) unmount(app);
  app = mount(Host, { target: document.body, props: props(over) as never });
  flushSync();
};
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (node: Element | null) => {
  (node as HTMLElement).click();
  flushSync();
};
const header = () => document.querySelector<HTMLElement>('[data-testid="run-card"] button')!;

it("header shows label, summary, status and the model, turns, tokens meta", () => {
  render();
  const card = q("run-card")!;
  expect(card.getAttribute("data-status")).toBe("done");
  expect(card.textContent).toContain("Inline task");
  expect(card.textContent).toContain("Find the callers of foo");
  expect(q("run-meta")!.textContent).toBe("haiku · 3/10 turns · 2.0k tokens");
});

it("meta leaves out what is unknown (a running call has no usage yet)", () => {
  render({ status: "running", usage: undefined, turns: undefined, model: undefined });
  expect(q("run-meta")).toBeNull();
  render({ status: "running", usage: undefined, turns: undefined, model: "sonnet" });
  expect(q("run-meta")!.textContent).toBe("sonnet");
  render({ turns: { used: 1 }, model: undefined, usage: undefined });
  expect(q("run-meta")!.textContent).toBe("1 turn");
});

it("body is collapsed by default; opening the card shows the steps disclosure, collapsed too; its click shows the steps", () => {
  render();
  expect(q("run-steps")).toBeNull();
  expect(q("step")).toBeNull();
  click(header());
  const toggle = q("run-steps-toggle")!;
  expect(toggle.textContent).toContain("2 steps");
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(q("step")).toBeNull();
  click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(q("step")!.textContent).toBe("a step");
});

it("awaiting a permission holds the card and its steps open, also against a click on the header", () => {
  render({ status: "running", awaiting: true });
  expect(q("step")).not.toBeNull();
  click(header());
  expect(q("step")).not.toBeNull();
});

it("shows the result and the changed files when open", () => {
  render({ withResult: true, filesChanged: ["src/a.ts", "src/b.ts"] });
  click(header());
  expect(q("result")!.textContent).toBe("foo is called by bar");
  expect(q("run-files")!.textContent).toContain("src/a.ts");
  expect(q("run-files")!.textContent).toContain("src/b.ts");
});

it("Stop shows only while running and calls onCancel", () => {
  const onCancel = vi.fn(async () => {});
  render({ status: "done", onCancel });
  expect(q("run-stop")).toBeNull();
  render({ status: "running", onCancel });
  const stop = q("run-stop")!;
  expect(stop.getAttribute("aria-label")).toBe("Stop Inline task Find the callers of foo");
  click(stop);
  expect(onCancel).toHaveBeenCalledTimes(1);
});

it("a failed Stop request shows its error next to the card", async () => {
  const onCancel = vi.fn(async () => {
    throw new Error("unknown_subagent");
  });
  render({ status: "running", onCancel });
  click(q("run-stop"));
  await new Promise((r) => setTimeout(r, 0));
  flushSync();
  expect(q("run-stop-error")!.textContent).toContain("unknown_subagent");
});

it("a background run asks before it stops", () => {
  const onCancel = vi.fn(async () => {});
  render({ status: "running", background: true, onCancel });
  expect(q("run-background")).not.toBeNull();
  click(q("run-stop"));
  expect(onCancel).not.toHaveBeenCalled();
  expect(document.querySelector('[data-testid="run-stop-dialog"]')).not.toBeNull();
  click(document.querySelector('[data-testid="run-stop-confirm"]'));
  expect(onCancel).toHaveBeenCalledTimes(1);
});

it("a restored run without step parts says that steps are not kept", () => {
  render({ stepCount: 0, stepsKept: false });
  click(header());
  expect(q("run-steps-note")!.textContent!.trim()).toBe("The steps of this run were not kept.");
  expect(q("run-steps-toggle")).toBeNull();
});

it("a live run with no step yet does not show the restart note", () => {
  render({ status: "running", stepCount: 0, awaiting: true, withSteps: false });
  expect(q("run-steps-note")).toBeNull();
});

it("at 390px nothing is fixed wide: no px widths, min-w-0 and wrapping on every text container", () => {
  render({ withResult: true, filesChanged: ["a/very/long/path/to/a/file-with-a-long-name.ts"], awaiting: true });
  click(header());
  const html = document.body.innerHTML;
  expect(html).not.toMatch(/(?:^|[\s:"])(?:min-|max-)?w-\[\d+px\]/);
  expect(html).not.toMatch(/\bw-(?:64|72|80|96)\b/);
  expect(q("run-card")!.className).toContain("min-w-0");
  expect(q("run-meta-compact")!.className).toMatch(/flex-wrap/);
  expect(q("run-files")!.className).toMatch(/\[overflow-wrap:anywhere\]|break-all|break-words/);
  expect(q("run-meta")!.className).toContain("max-md:hidden");
  expect(q("run-meta-compact")!.className).toContain("md:hidden");
});

it("touch targets: the Stop button and the steps disclosure are 44px on coarse pointers, both have a focus ring", () => {
  render({ status: "running", onCancel: async () => {}, awaiting: true });
  for (const node of [q("run-stop")!, q("run-steps-toggle")!]) {
    expect(node.className).toContain("pointer-coarse:");
    expect(node.className).toContain("focus-visible:outline-2");
  }
  expect(q("run-stop")!.className).toContain("pointer-coarse:size-11");
  expect(q("run-steps-toggle")!.className).toContain("pointer-coarse:min-h-11");
});

it("onOpen shows an Open button (touch target 44px) that opens the run; none without it (GH-718)", () => {
  render();
  expect(q("run-open")).toBeNull();
  const open = vi.fn();
  render({ onOpen: open });
  const button = q("run-open")!;
  expect(button.getAttribute("aria-label")).toContain("Find the callers of foo");
  expect(button.className).toContain("pointer-coarse:size-11");
  click(button);
  expect(open).toHaveBeenCalledTimes(1);
});
