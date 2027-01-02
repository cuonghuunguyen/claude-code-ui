// @module-tag regression
// A tool call that is stopped while its handler works must have no effect, or say what it did (docs/spec.md "Stopped tool calls").
// Claude and OpenCode sessions call the same handlers through an MCP server, Codex sessions call them directly.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { createAgentTerminals } from "../src/agent-terminals.ts";
import { createDaemonMcp } from "../src/daemon-mcp.ts";
import { createOrchestration } from "../src/orchestration.ts";
import { fakeSessions } from "./fake-sessions.ts";
import { createSessionSettings } from "../src/session-settings.ts";

type Args = Record<string, unknown>;
const connect = async (instance: any) => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await instance.connect(b);
  const c = new Client({ name: "t", version: "1" });
  await c.connect(a);
  return c;
};

const text = (r: any) => ({ ok: !r.isError, text: r.content[0].text as string });

/** The daemon's waits by name: `at` runs when a tool reaches one, `effects` has what changed. */
function daemon() {
  const effects: string[] = [];
  /** What a tool asked for, also when it was undone. */
  const tried: string[] = [];
  const links = createSessionSettings();
  const sessions = new Map<string, any>();
  let at: { wait: string; then: () => void } | undefined;
  const wait = async (name: string) => {
    if (at?.wait === name) at.then();
    await new Promise((r) => setTimeout(r, slow.get(name) ?? 5));
  };
  const slow = new Map<string, number>();
  let rollback: (() => Promise<unknown>) | undefined;
  let failRemove: string | undefined;
  const session = (id: string, state = "idle") => {
    const s = {
      id, cwd: "/repo", state, cli: true,
      isLive: () => true,
      live: () => s.cli,
      activity: () => ({ received: 0, at: 0, progress: 0 }),
      info: () => ({ state: s.state, permissionMode: "default" }),
      working: () => false,
      subscribe: () => () => {},
      interrupt: async () => (effects.push(`interrupt ${id}`), await wait("interrupt"), (s.state = "idle"), undefined),
      restartQuery: () => (effects.push(`close ${id}`), (s.cli = false), undefined),
      close: async () => {},
    };
    sessions.set(id, s);
    return s;
  };
  session("C");
  const orchestration = createOrchestration({
    links,
    settings: () => ({ enabled: true, workerCap: 5, workerMode: "coordinator", workerNotifications: true }) as any,
    sessions: fakeSessions(sessions, {
      open: async (id: string) => (await wait("find"), id === "W" ? { session: session("W") } : {}),
      create: async () => (tried.push("create"), await wait("create"), session("new")),
    }),
    prompt: async (s, _text, stillWanted) => {
      tried.push("prompt");
      await wait("sync");
      if (stillWanted && !stillWanted()) return "cancelled";
      effects.push(`prompt ${s.id}`);
      return undefined;
    },
    allowed: (p) => p,
    projects: () => ["/repo"],
    worktrees: async () => (await wait("worktrees"), undefined),
    removing: () => false,
    createWorktree: async (_repo, o) => {
      tried.push("worktree");
      await wait("worktree");
      effects.push("worktree");
      try {
        await o.onCreated?.({ path: "/wt/b", branch: "b" } as any);
      } catch (e) {
        await rollback?.();
        effects.splice(effects.indexOf("worktree"), 1);
        throw e;
      }
      await wait("unlock");
      return { path: "/wt/b", branch: "b" };
    },
    port: () => 1,
    heldElsewhere: () => false,
    models: () => [],
    agents: async () => (await wait("agents"), ["claude"]),
    remove: async (id, stillWanted) => {
      await wait("locate");
      if (stillWanted && !stillWanted()) return { code: "cancelled", message: "cancelled" };
      if (failRemove) return { code: "delete_failed", message: failRemove };
      sessions.delete(id);
      links.delete([id]);
      if (id !== "new") effects.push(`remove ${id}`);
      return undefined;
    },
    stopWaitMs: 200,
  });
  const terms = [{ id: "t1", title: "T1", cwd: "/repo", login: false }];
  const group = createAgentTerminals({
    terminals: {
      all: () => terms,
      buffer: () => "",
      write: (_id, data) => (effects.push(`write ${data.trim()}`), undefined),
      attach: () => () => {},
      open: (cwd, title) => (effects.push(`open ${title}`), terms.push({ id: "t2", title: title!, cwd, login: false }), { id: "t2", title: title! }),
      close: (id) => (effects.push(`shut ${id}`), undefined),
    },
    worktrees: async () => (await wait("worktrees"), [{ path: "/repo" }]),
    known: () => [],
    enabled: () => true,
  });
  const terminals = createDaemonMcp({ groups: [group], session: () => ({ cwd: "/repo" }) });
  const link = (id = "W") => links.set(id, { coordinatorId: "C", name: "w", cwd: "/repo", port: 1 });
  /** A direct call that is stopped when it reaches `stopAt`; its real result. */
  const stopped = async (name: string, args: Args, stopAt: string) => {
    const ctl = new AbortController();
    const reached = vi.fn(() => ctl.abort());
    at = { wait: stopAt, then: reached };
    const tool = [...orchestration.tools("C"), ...terminals.toolsFor("C", "codex")].find((t) => t.name === name)!;
    const r = text(await tool.handler(args as never, { signal: ctl.signal }));
    at = undefined;
    expect(reached).toHaveBeenCalled();
    return r;
  };
  return { onRollback: (f: typeof rollback) => (rollback = f), slow: (w: string, ms: number) => slow.set(w, ms), effects, tried, sessions, links, session, link, orchestration, terminals, stopped, failRemove: (m: string) => (failRemove = m), when: (w: string, then: () => void) => (at = { wait: w, then }) };
}

const start = { name: "n", prompt: "go", agent: "claude" };
const HERE = { ...start, cwd: "/tmp" };
const BRANCH = { ...start, project: "/repo", branch: "b" };

describe("a tool call that is stopped while it works", () => {
  it.each([
    ["Claude", (d: ReturnType<typeof daemon>) => [d.orchestration.mcpServers("C")!.orchestration!.instance, d.terminals.mcpServers("C")!["claude-ui"]!.instance]],
    ["OpenCode", (d: ReturnType<typeof daemon>) => (d.orchestration.mcpServers("C"), [d.orchestration.mcpServerFor("C"), d.terminals.mcpServerFor("C")])],
  ])("%s: changes nothing after the Stop", async (_engine, servers) => {
    const d = daemon();
    d.link();
    const [workers, terminals] = await Promise.all(servers(d).map(connect));
    for (const [client, name, args, at] of [
      [workers!, "worker_start", HERE, "agents"],
      [workers!, "worker_start", BRANCH, "worktree"],
      [workers!, "worker_send", { name: "w", text: "x" }, "find"],
      [terminals!, "terminal_open", { title: "late" }, "worktrees"],
      [terminals!, "terminal_run", { terminal: "t1", command: "ls" }, "worktrees"],
    ] as const) {
      const ctl = new AbortController();
      d.sessions.delete("W");
      d.when(at, () => ctl.abort());
      await expect(client.callTool({ name, arguments: args }, undefined, { signal: ctl.signal })).rejects.toThrow();
      await new Promise((r) => setTimeout(r, 80));
      expect([name, d.effects, [...d.sessions.keys()].filter((id) => id === "new")]).toEqual([name, [], []]);
    }
  });

  it.each([
    ["worker_start", HERE, "agents"],
    ["worker_start", BRANCH, "agents"],
    ["worker_start", HERE, "create"],
    ["worker_start", HERE, "sync"],
    ["worker_start", BRANCH, "worktree"],
    ["worker_start", BRANCH, "create"],
    ["worker_start", BRANCH, "sync"],
    ["worker_send", { name: "w", text: "x" }, "find"],
    ["worker_send", { name: "w", text: "x" }, "sync"],
    ["worker_stop", { name: "w" }, "find"],
    ["worker_close", { name: "w" }, "find"],
    ["worker_keep_open", { name: "w", keepOpen: true }, "find"],
    ["worker_remove", { name: "w" }, "locate"],
    ["terminal_open", { title: "T" }, "worktrees"],
    ["terminal_run", { terminal: "t1", command: "ls" }, "worktrees"],
  ])("%s %j, stopped at %s: no effect, and it says so", async (name, args, at) => {
    const d = daemon();
    d.link();
    const before = JSON.stringify(d.links.entries());
    expect(await d.stopped(name, args, at)).toEqual({ ok: false, text: "The call was stopped before it took effect." });
    expect(d.effects).toEqual([]);
    // Nothing new was begun after the Stop, up to the check before the prompt.
    expect(d.tried).toEqual({ worktree: ["worktree"], create: [...(args === BRANCH ? ["worktree"] : []), "create", "prompt"], sync: [...(args === BRANCH ? ["worktree"] : []), ...(name === "worker_start" ? ["create"] : []), "prompt"] }[at] ?? []);
    expect(d.sessions.has("new")).toBe(false);
    expect(JSON.stringify(d.links.entries())).toBe(before);
    // Nothing of the stopped call holds the name.
    if (name === "worker_start") expect(JSON.parse((await d.orchestration.tools("C").find((t) => t.name === name)!.handler(args as never, {}) as any).content[0].text)).toMatchObject({ name: "n" });
  });

  it("terminal_close keeps the terminal", async () => {
    const d = daemon();
    await d.terminals.toolsFor("C", "codex").find((t) => t.name === "terminal_open")!.handler({ title: "T" } as never, {});
    expect(await d.stopped("terminal_close", { terminal: "T" }, "worktrees")).toMatchObject({ ok: false });
    expect(d.effects).toEqual(["open T"]);
  });

  it("worker_start keeps the folder and branch of a session that it could not remove, and names all three", async () => {
    const d = daemon();
    d.failRemove("disk full");
    expect(await d.stopped("worker_start", BRANCH, "create")).toEqual({ ok: false, text: "The call was stopped before it took effect. Not removed: session new (disk full), worktree /wt/b, branch b." });
    expect(d.effects).toEqual(["worktree"]);
    // It is still a worker of the coordinator: worker_remove reaches it.
    expect(d.links.get("new")).toMatchObject({ coordinatorId: "C", name: "n" });
    expect(await d.stopped("worker_start", { ...HERE, name: "n2" }, "create")).toEqual({ ok: false, text: "The call was stopped before it took effect. Not removed: session new (disk full)." });
  });

  it("a stopped worker_start frees its name once: a later call that has the name by then keeps it", async () => {
    const d = daemon();
    const call = async (branch: string, signal?: AbortSignal) => text((await d.orchestration.tools("C").find((t) => t.name === "worker_start")!.handler({ ...BRANCH, branch } as never, { signal })) as any);
    const ctl = new AbortController();
    const others: Promise<{ ok: boolean; text: string }>[] = [];
    // The second call takes the name while git still rolls back the first one; the third comes when the first one has ended.
    d.onRollback(() => {
      d.onRollback(undefined);
      others.push(call("b2"));
      return new Promise((r) => setTimeout(r, 20));
    });
    d.when("sync", () => (d.when("", () => {}), d.slow("worktree", 60), ctl.abort()));
    expect((await call("b1", ctl.signal)).ok).toBe(false);
    others.push(call("b3"));
    expect((await Promise.all(others)).map((r) => r.ok)).toEqual([true, false]);
    expect(d.links.entries().filter(([, l]) => l.name === "n")).toHaveLength(1);
  });

  it("worker_start that gave the worker its prompt returns the worker", async () => {
    const d = daemon();
    const r = await d.stopped("worker_start", BRANCH, "unlock");
    expect(r.ok).toBe(true);
    expect(JSON.parse(r.text)).toMatchObject({ name: "n", sessionId: "new" });
    expect(d.effects).toEqual(["worktree", "prompt new"]);
  });

  it("worker_close says that it interrupted the worker", async () => {
    const d = daemon();
    d.link();
    d.session("W", "running");
    expect(await d.stopped("worker_close", { name: "w" }, "interrupt")).toEqual({ ok: false, text: "Worker w was interrupted; the call was stopped before its CLI closed." });
    expect(d.effects).toEqual(["interrupt W"]);
  });
});
