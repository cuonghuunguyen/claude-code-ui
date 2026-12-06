// @module-tag user-visible
// Ported from packages/web/src/repos-hook.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import type { GitRepo } from "@claude-ui/protocol";
import { repos } from "@/lib/runes/repos.svelte.ts";

const stops: (() => void)[] = [];
afterEach(() => {
  for (const s of stops.splice(0)) s();
});

const repo: GitRepo = { path: "/p/api", rel: "api", kind: "nested" };
type P = { cwd?: string; connected?: boolean; openFiles?: string[]; seq?: number; fresh?: number };
function setup(reply: (m: { type: string }) => unknown) {
  const sent: Record<string, unknown>[] = [];
  const client = { request: vi.fn(async (m: Record<string, unknown>) => (sent.push(m), reply(m as { type: string }))) } as never;
  const props = $state<Required<P>>({ cwd: "/p", connected: true, openFiles: [], seq: 0, fresh: 0 });
  let out!: ReturnType<typeof repos>;
  let mounted = false;
  const render = async ({ cwd = "/p", connected = true, openFiles = [], seq = 0, fresh = 0 }: P = {}) => {
    Object.assign(props, { cwd, connected, openFiles, seq, fresh });
    if (!mounted) {
      mounted = true;
      stops.push(
        $effect.root(() => {
          out = repos(
            () => client,
            () => props.cwd,
            () => ({ connected: props.connected, openFiles: props.openFiles, seq: props.seq, fresh: props.fresh }),
          );
        }),
      );
    }
    await settle();
  };
  return { sent, render, out: () => out };
}

it("useRepos sends git.repos with openFiles, re-asks on seq, fresh and cwd, and gives null for a reply without repos", async () => {
  const t = setup(() => ({ repos: [repo] }));
  await t.render({ openFiles: ["/p/b.ts", "/p/a.ts"] });
  expect(t.sent).toEqual([{ type: "git.repos", cwd: "/p", openFiles: ["/p/a.ts", "/p/b.ts"] }]);
  expect(t.out().repos).toEqual([repo]);
  await t.render({ openFiles: ["/p/a.ts", "/p/b.ts"] });
  expect(t.sent).toHaveLength(1);
  await t.render({ openFiles: ["/p/a.ts", "/p/b.ts"], seq: 1 });
  expect(t.sent[1]).not.toHaveProperty("fresh");
  await t.render({ openFiles: ["/p/a.ts", "/p/b.ts"], seq: 1, fresh: 1 });
  expect(t.sent[2]).toMatchObject({ fresh: true });
  await t.render({ cwd: "/q", seq: 1, fresh: 1 });
  expect(t.sent[3]).toEqual({ type: "git.repos", cwd: "/q" });
  expect(t.sent[3]).not.toHaveProperty("fresh");
  const old = setup(() => ({}));
  await old.render();
  expect(old.out().repos).toBeNull();
});

it("useRepos waits while disconnected, is unknown until the reply, and a failing request gives null", async () => {
  const t = setup(() => ({ repos: [] }));
  await t.render({ connected: false });
  expect(t.sent).toEqual([]);
  expect(t.out().repos).toBeUndefined();
  const failing = setup(() => Promise.reject(Object.assign(new Error("x"), { code: "internal" })));
  await failing.render();
  expect(failing.out().repos).toBeNull();
  const denied = setup(() => Promise.reject(Object.assign(new Error("x"), { code: "cwd_not_allowed" })));
  await denied.render();
  expect(denied.out().repos).toEqual([]);
});
