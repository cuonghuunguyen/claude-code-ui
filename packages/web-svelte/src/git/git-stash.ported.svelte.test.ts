// @module-tag user-visible
// @module-tag smoke
// Ported from packages/web/src/git-stash.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import type { connect } from "@web/client.ts";
import type { OpReply } from "@web/git-remote-ops.ts";
import StashSection from "./git-stash.svelte";
import { resetPageForTests, setRecommendationHost } from "@web/recommendations.ts";

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
afterEach(() => act(() => root.render(null)));
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const h = (n: number) => String(n).repeat(40);
const STASHES = [
  { index: 0, hash: h(1), message: "On main: second", time: 1_700_000_000 },
  { index: 1, hash: h(2), message: "On main: first", time: 1_700_000_000 },
];
const q = (id: string, from: ParentNode = document) => from.querySelector<HTMLElement>(`[data-testid=${id}]`)!;
const click = (e: HTMLElement) => act(async () => e.click());

async function mount(open = true) {
  const request = vi.fn(async () => ({ stashes: STASHES }));
  const onRun = vi.fn();
  const client = { request } as unknown as ReturnType<typeof connect>;
  root.render(StashSection, { client: client, cwd: "/p", version: 0, busy: false, onRun: onRun, open: open }); await settle();
  await flush();
  return { request, onRun };
}

it("Apply sends the entry's index and hash, and the result line says Applied or conflicts; Pop sends git.stashPop; Drop sends nothing until the confirm, and Cancel sends nothing", async () => {
  const c = await mount();
  await click(q("stash-apply", document.querySelectorAll("[data-testid=stash-row]")[1] as HTMLElement));
  const [msg, done, running] = c.onRun.mock.calls[0];
  expect(msg).toEqual({ type: "git.stashApply", cwd: "/p", index: 1, hash: h(2) });
  expect(running).toBe("Applying stash@{1}…");
  expect(done({ written: { output: "", refs: null } } as OpReply)).toBe("Applied stash@{1}");
  expect(done({ written: { output: "", refs: null, operation: { kind: "conflict", conflicted: ["a.txt"] } } } as OpReply)).toBe("Applying stash@{1} stopped on conflicts: see the Changes tab");
  await click(q("stash-pop"));
  expect(c.onRun.mock.calls[1][0]).toEqual({ type: "git.stashPop", cwd: "/p", index: 0, hash: h(1) });
  await click(q("stash-drop"));
  expect(q("git-stash-drop-dialog").textContent).toContain("Drop stash@{0}?");
  await click(q("git-stash-drop-cancel"));
  expect(c.onRun, "after Cancel").toHaveBeenCalledTimes(2);
  await click(q("stash-drop"));
  await click(q("git-stash-drop-confirm"));
  expect(c.onRun.mock.calls[2][0]).toEqual({ type: "git.stashDrop", cwd: "/p", index: 0, hash: h(1) });
});

it("GH-722: the first stash drop confirm shows the Local history hint, the second does not, even with recommendations toasts showing", async () => {
  localStorage.clear();
  resetPageForTests();
  setRecommendationHost(undefined);
  await mount();
  await click(q("stash-drop"));
  expect(q("rec-local-history").textContent).toContain("The replaced text stays in the Timeline.");
  await click(q("git-stash-drop-cancel"));
  expect(document.querySelector("[data-testid=rec-local-history]")).toBeNull();
  await click(q("stash-drop"));
  expect(q("git-stash-drop-dialog").textContent).toContain("Drop stash@{0}?");
  expect(document.querySelector("[data-testid=rec-local-history]"), "once ever").toBeNull();
  localStorage.clear();
  resetPageForTests();
});
