// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import ViewerDialog from "./viewer-dialog.svelte";

window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as never;

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});
const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 0));
    flushSync();
  }
};
const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const client = { request: vi.fn(async () => ({})), onFsChanged: () => () => {} } as never;
const open = async (props: Record<string, unknown>) => {
  app = mount(ViewerDialog, { target: document.body, props: { client, cwd: "/w", onClose: () => {}, onOpenInEditor: () => {}, ...props } as never });
  await settle();
};

it("a plan target renders markdown in a modal labelled Plan", async () => {
  await open({ target: { kind: "plan", plan: "# Plan\n\n- **one**" } });
  expect(q("[data-testid=viewer-plan] [data-streamdown=strong]")).not.toBeNull();
  const d = q("[role=dialog]")!;
  expect(d.getAttribute("aria-modal")).toBe("true");
  expect(document.getElementById(d.getAttribute("aria-labelledby")!)!.textContent).toBe("Plan");
});

it("Close calls onClose", async () => {
  const onClose = vi.fn();
  await open({ target: { kind: "plan", plan: "x" }, onClose });
  q("[data-testid=viewer-close]")!.click();
  await settle();
  expect(onClose).toHaveBeenCalledOnce();
});

it("a diff target offers Open in Files tab, and Open in tab only with the handler", async () => {
  const target = { kind: "diff", call: { type: "tool_call", id: "t1", toolUseId: "t1", tool: "Edit", input: { file_path: "/w/b.ts", old_string: "a", new_string: "b" }, status: "done" } };
  const onOpenInEditor = vi.fn();
  await open({ target, onOpenInEditor });
  expect(q("[data-testid=viewer-open-tab]")).toBeNull();
  q("[data-testid=viewer-open-editor]")!.click();
  expect(onOpenInEditor).toHaveBeenLastCalledWith("/w/b.ts", undefined);
});
