// @module-tag user-visible
import { afterEach, expect, it, vi } from "vitest";
import type { connect } from "@web/client.ts";
import { forgetRemoteOps } from "@web/git-remote-ops.ts";
import { click, q, render, settle } from "./dialogs-test-utils.svelte";
import RollbackDialog from "./rollback-dialog.svelte";
import Host from "./rollback-dialog-host.svelte";

let view: ReturnType<typeof render> | undefined;
afterEach(() => {
  view?.unmount();
  forgetRemoteOps();
});

it("lists what a rollback does, offers deleting added files and sends git.rollback with the token", async () => {
  const sent: Record<string, unknown>[] = [];
  const client = {
    request: vi.fn(async (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.type === "git.rollbackPreview") return { preview: { token: "tok", files: [{ path: "a.txt", kind: "M" }, { path: "n.txt", kind: "A" }] } };
      return { written: { output: "", refs: "s2" } };
    }),
  } as unknown as ReturnType<typeof connect>;
  const onClose = vi.fn();
  const onDone = vi.fn();
  view = render(RollbackDialog, { client, cwd: "/p", paths: ["a.txt", "n.txt"], onClose, onDone });
  await settle();
  expect(document.querySelectorAll("[data-testid=rollback-file]")).toHaveLength(2);
  await click(q("rollback-delete-added"));
  await click(q("rollback-confirm"));
  expect(sent.at(-1)).toEqual({ type: "git.rollback", cwd: "/p", paths: ["a.txt", "n.txt"], token: "tok", deleteAdded: true });
  expect(onClose).toHaveBeenCalled();
  expect(onDone).toHaveBeenCalledWith(["a.txt", "n.txt"]);
});

it("a refused preview shows the reason and only Cancel", async () => {
  const client = { request: vi.fn(async () => Promise.reject(new Error("Changed since"))) } as unknown as ReturnType<typeof connect>;
  view = render(RollbackDialog, { client, cwd: "/p", paths: ["a.txt"], onClose: vi.fn(), onDone: vi.fn() });
  await settle();
  expect(q("rollback-dialog")!.textContent).toContain("Changed since");
  expect(q("rollback-confirm")).toBeNull();
});

it("the row menu opens on right click with Add to prompt and Rollback", async () => {
  const onRollback = vi.fn();
  const onMention = vi.fn();
  view = render(Host, { onRollback, onMention });
  await settle();
  q("row")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
  await settle();
  expect(q("row-mention")).toBeTruthy();
  await click(q("row-rollback"));
  expect(onRollback).toHaveBeenCalled();
});
