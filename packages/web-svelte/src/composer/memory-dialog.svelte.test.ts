// @module-tag user-visible
// @vitest-environment jsdom
import { mount, unmount } from "svelte";
import type { MemoryListResult } from "@claude-ui/protocol";
import { afterEach, expect, it, vi } from "vitest";
import MemoryDialog from "./memory-dialog.svelte";
import { q, settle } from "./dialog-test-utils.ts";

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

async function render(answer: () => Promise<MemoryListResult>, onOpen = (_: string) => {}) {
  app = mount(MemoryDialog as never, { target: document.body, props: { open: true, cwd: "/p", sessionId: "s", engine: "claude", request: answer, onOpen, onClose: () => {} } });
  await settle();
}

it("lists the files by scope with their tokens; a click opens the path", async () => {
  const onOpen = vi.fn();
  await render(async () => ({ files: [{ path: "/p/CLAUDE.md", scope: "project", tokens: 12 }, { path: "/h/.claude/CLAUDE.md", scope: "user" }] }), onOpen);
  expect(q("memory-user")!.textContent).toContain("/h/.claude/CLAUDE.md");
  expect(q("memory-project")!.textContent).toContain("12 tokens");
  expect(q("memory-local")).toBeNull();
  q("memory-project")!.querySelector("button")!.click();
  expect(onOpen).toHaveBeenCalledWith("/p/CLAUDE.md");
});

it("shows the empty text; a failed load shows its error and Retry asks again", async () => {
  let fail = true;
  await render(async () => {
    if (fail) throw new Error("no daemon");
    return { files: [] };
  });
  expect(q("memory-error")!.textContent).toContain("no daemon");
  fail = false;
  q("memory-retry")!.click();
  await settle();
  expect(q("memory-empty")).not.toBeNull();
});
