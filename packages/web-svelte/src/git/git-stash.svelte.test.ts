// @module-tag user-visible
import { afterEach, expect, it, vi } from "vitest";
import type { connect } from "@web/client.ts";
import type { OpReply } from "@web/git-remote-ops.ts";
import { resetPageForTests, setRecommendationHost } from "@web/recommendations.ts";
import { click, q, render, settle, typeInto } from "./dialogs-test-utils.svelte";
import StashSection from "./git-stash.svelte";

let view: ReturnType<typeof render> | undefined;
afterEach(() => view?.unmount());

const h = (n: number) => String(n).repeat(40);
const STASHES = [
  { index: 0, hash: h(1), message: "On main: second", time: 1_700_000_000 },
  { index: 1, hash: h(2), message: "On main: first", time: 1_700_000_000 },
];
const rowsOf = () => [...document.querySelectorAll<HTMLElement>("[data-testid=stash-row]")];

async function setup(open = true) {
  const request = vi.fn(async () => ({ stashes: STASHES }));
  const onRun = vi.fn();
  const client = { request } as unknown as ReturnType<typeof connect>;
  view?.unmount();
  view = render(StashSection, { client, cwd: "/p", version: 0, busy: false, onRun, open });
  await settle();
  return { request, onRun };
}

it("loads and lists the entries only while open", async () => {
  const closed = await setup(false);
  expect(closed.request).not.toHaveBeenCalled();
  expect(q("stash-section")).toBeNull();
  const c = await setup();
  expect(c.request).toHaveBeenCalledWith({ type: "git.stashList", cwd: "/p" });
  expect(rowsOf()).toHaveLength(2);
  expect(q("stash-section")!.textContent).toContain("Stashes (2)");
});

it("Apply sends the entry's index and hash and the result line says Applied or conflicts; Pop sends git.stashPop; Drop waits for the confirm", async () => {
  const c = await setup();
  await click(q("stash-apply", rowsOf()[1]));
  const [msg, done, running] = c.onRun.mock.calls[0]!;
  expect(msg).toEqual({ type: "git.stashApply", cwd: "/p", index: 1, hash: h(2) });
  expect(running).toBe("Applying stash@{1}…");
  expect(done({ written: { output: "", refs: null } } as OpReply)).toBe("Applied stash@{1}");
  expect(done({ written: { output: "", refs: null, operation: { kind: "conflict", conflicted: ["a.txt"] } } } as OpReply)).toBe("Applying stash@{1} stopped on conflicts: see the Changes tab");
  await click(q("stash-pop"));
  expect(c.onRun.mock.calls[1]![0]).toEqual({ type: "git.stashPop", cwd: "/p", index: 0, hash: h(1) });
  await click(q("stash-drop"));
  expect(q("git-stash-drop-dialog")!.textContent).toContain("Drop stash@{0}?");
  await click(q("git-stash-drop-cancel"));
  expect(c.onRun, "after Cancel").toHaveBeenCalledTimes(2);
  await click(q("stash-drop"));
  await click(q("git-stash-drop-confirm"));
  expect(c.onRun.mock.calls[2]![0]).toEqual({ type: "git.stashDrop", cwd: "/p", index: 0, hash: h(1) });
});

it("the push dialog sends the message and includeUntracked only when set", async () => {
  const c = await setup();
  await click(q("stash-push"));
  await click(q("git-stash-push-confirm"));
  expect(c.onRun.mock.calls[0]![0]).toEqual({ type: "git.stashPush", cwd: "/p" });
  await click(q("stash-push"));
  await typeInto(q<HTMLInputElement>("stash-message"), " wip ");
  await click(q("stash-untracked"));
  await click(q("git-stash-push-confirm"));
  expect(c.onRun.mock.calls[1]![0]).toEqual({ type: "git.stashPush", cwd: "/p", message: "wip", includeUntracked: true });
});

it("GH-722: the first stash drop confirm shows the Local history hint, the second does not", async () => {
  localStorage.clear();
  resetPageForTests();
  setRecommendationHost(undefined);
  await setup();
  await click(q("stash-drop"));
  expect(q("rec-local-history")!.textContent).toContain("The replaced text stays in the Timeline.");
  await click(q("git-stash-drop-cancel"));
  expect(q("rec-local-history")).toBeNull();
  await click(q("stash-drop"));
  expect(q("git-stash-drop-dialog")!.textContent).toContain("Drop stash@{0}?");
  expect(q("rec-local-history"), "once ever").toBeNull();
  localStorage.clear();
  resetPageForTests();
});
