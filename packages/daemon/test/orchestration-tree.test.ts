// @module-tag user-visible
// GH-454: worker trees. Unit level: createOrchestration with fake deps (a worker may start workers, depth and children limits).
import { describe, expect, it, vi } from "vitest";
import { BackgroundRunningError } from "../src/engine.ts";
import { createOrchestration } from "../src/orchestration.ts";
import { fakeSessions } from "./fake-sessions.ts";
import { createSessionSettings } from "../src/session-settings.ts";

type Fake = { id: string; cli: boolean; state: string; mode: string; works: boolean };
function fakeSession(id: string, live = true): any {
  const f: Fake = { id, cli: live, state: "idle", mode: "default", works: false };
  return Object.assign(f, {
    cwd: "/tmp",
    isLive: () => true,
    live: () => f.cli,
    activity: () => ({ received: 0, at: 0, progress: 0 }),
    info: () => ({ state: f.state, permissionMode: f.mode }),
    working: () => f.works,
    subscribe: () => () => {},
    interrupt: async () => {},
    restartQuery: () => {
      f.cli = false;
    },
    close: async () => {},
  });
}

type Cfg = { enabled: boolean; workerCap: number; workerMode: string; workerNotifications: boolean; closeFinished: boolean };

function setup(links = createSessionSettings(), cfg: Partial<Cfg> = {}, limits: NonNullable<Parameters<typeof createOrchestration>[0]["limits"]> = {}) {
  const sessions = new Map<string, any>();
  const prompts: [string, string][] = [];
  const created: { cwd: string; s: any; init: any }[] = [];
  const agentCalls: string[] = [];
  const agentBox: { list: string[]; fail?: string } = { list: ["claude", "Explore", "orchestration:implementer", "orchestration:reviewer", "a:dup", "b:dup", "local-x"] };
  const settings: Cfg = { enabled: true, workerCap: 10, workerMode: "coordinator", workerNotifications: true, closeFinished: false, ...cfg };
  const removed: string[] = [];
  const o = createOrchestration({
    links,
    settings: () => settings as any,
    limits,
    sessions: fakeSessions(sessions, {
      create: (cwd: string, init: any) => {
        const s = fakeSession(`new-${created.length}`);
        sessions.set(s.id, s);
        created.push({ cwd, s, init });
        return s;
      },
    }),
    agents: async (cwd) => {
      agentCalls.push(cwd);
      if (agentBox.fail) throw new Error(agentBox.fail);
      return agentBox.list;
    },
    prompt: async (s, t) => {
      prompts.push([s.id, t]);
      return undefined;
    },
    allowed: (p) => p,
    projects: () => ["/repo"],
    worktrees: async () => undefined,
    removing: () => false,
    createWorktree: async (repo, opt) => {
      await tick(); // a worktree takes time: parallel starts meet at this await
      const r = { path: `/wt/${opt.branch}`, branch: opt.branch! };
      opt.onCreated?.(r as any);
      return r;
    },
    port: () => 1,
    heldElsewhere: () => false,
    models: () => [],
    remove: async (id) => {
      removed.push(id);
      sessions.delete(id);
      links.delete([id]);
      return undefined;
    },
    stopWaitMs: 50,
  });
  return { o, sessions, prompts, links, created, settings, removed, agentCalls, agentBox };
}

const turnEnd = { part: { type: "turn_result", id: "r", durationMs: 1, isError: false } } as any;
const tick = () => new Promise((r) => setTimeout(r, 10));

/** A tool call as the SDK would make it; the parsed JSON, or `{error}` for a tool error. */
async function call(o: ReturnType<typeof setup>["o"], coord: string, name: string, args: object = {}) {
  const t = o.tools(coord).find((x) => x.name === name)!;
  const r = (await t.handler(args as never, {})) as { content: { text: string }[]; isError?: boolean };
  return r.isError ? { error: r.content[0]!.text } : JSON.parse(r.content[0]!.text);
}

/** C <- W1 (impl) <- W2 (rev) [<- W3 (w3)], all live. */
function tree(o: ReturnType<typeof setup>, depth = 2) {
  const ids = ["C", "W1", "W2", "W3"].slice(0, depth + 1);
  for (const id of ids) o.sessions.set(id, fakeSession(id));
  const names = ["", "impl", "rev", "w3"];
  ids.slice(1).forEach((id, i) => o.links.set(id, { coordinatorId: ids[i]!, name: names[i + 1]!, cwd: "/tmp", port: 1 }));
  return ids.map((id) => o.sessions.get(id));
}

const start = (name: string, extra: object = {}) => ({ name, cwd: "/tmp", prompt: "go", ...extra });
/** A start that creates a worktree first (an await between the cap check and the link: the reservation counts). */
const wt = (name: string) => ({ name, project: "/repo", branch: `b-${name}`, prompt: "go" });

describe("worker tree: orchestration for workers", () => {
  it("a worker's query start gets the orchestration server while orchestration is on", () => {
    const { o, links, settings } = setup();
    links.set("W1", { coordinatorId: "C", name: "impl", cwd: "/tmp", port: 1 });
    expect(o.mcpServers("W1")).toHaveProperty("orchestration");
    settings.enabled = false;
    expect(o.mcpServers("W1")).toBeUndefined();
  });

  it("worker_start from a worker at the depth limit is a tool error naming the limit", async () => {
    const t = setup();
    tree(t);
    expect(await call(t.o, "W1", "worker_start", start("a"))).toMatchObject({ name: "a" });
    const before = t.created.length;
    const r = await call(t.o, "W2", "worker_start", start("b"));
    expect(r.error).toMatch(/tree depth limit reached/);
    expect(r.error).toMatch(/depth 2/);
    expect(t.created.length).toBe(before);
  });

  it("depth is recomputed from the links after a restart", async () => {
    const t = setup();
    tree(t);
    const again = setup(t.links);
    for (const [id, s] of t.sessions) again.sessions.set(id, s);
    expect((await call(again.o, "W2", "worker_start", start("b"))).error).toMatch(/tree depth limit reached/);
  });

  it("worker_start beyond maxChildren is a tool error; closed workers do not count", async () => {
    const t = setup(undefined, {}, { maxChildren: 2 });
    const [C] = tree(t, 1);
    expect(await call(t.o, "C", "worker_start", start("a"))).toMatchObject({ name: "a" });
    // W1 (impl) is live as well: two live workers of C.
    expect((await call(t.o, "C", "worker_start", start("b"))).error).toMatch(/Children limit reached/);
    t.sessions.get("new-0").cli = false;
    expect(await call(t.o, "C", "worker_start", start("b"))).toMatchObject({ name: "b" });
    expect(C).toBeDefined();
  });

  it("parallel worker_start at the children limit: exactly one passes", async () => {
    const t = setup(undefined, {}, { maxChildren: 1 });
    t.sessions.set("C", fakeSession("C"));
    const rs = await Promise.all([call(t.o, "C", "worker_start", start("a")), call(t.o, "C", "worker_start", start("b"))]);
    expect(rs.filter((r) => r.error).length).toBe(1);
    expect(rs.filter((r) => r.name).length).toBe(1);
  });

  it("two coordinators each run up to their own cap", async () => {
    const t = setup(undefined, { workerCap: 2 });
    tree(t);
    t.sessions.set("D", fakeSession("D"));
    expect((await call(t.o, "C", "worker_start", start("a"))).error).toMatch(/Maximum workers per tree/);
    expect(await call(t.o, "D", "worker_start", start("a"))).toMatchObject({ name: "a" });
    expect(await call(t.o, "D", "worker_start", start("b"))).toMatchObject({ name: "b" });
    expect((await call(t.o, "D", "worker_start", start("c"))).error).toMatch(/Maximum workers per tree/);
    expect((await call(t.o, "C", "worker_start", start("a"))).error).toMatch(/Maximum workers per tree/);
  });

  it("a depth-2 worker counts in its root's tree", async () => {
    const t = setup(undefined, { workerCap: 2 });
    tree(t, 1);
    t.sessions.set("D", fakeSession("D"));
    expect(await call(t.o, "W1", "worker_start", start("x"))).toMatchObject({ name: "x" });
    expect((await call(t.o, "C", "worker_start", start("a"))).error).toMatch(/Maximum workers per tree/);
    expect((await call(t.o, "W1", "worker_start", start("y"))).error).toMatch(/Maximum workers per tree/);
    expect(await call(t.o, "D", "worker_start", start("a"))).toMatchObject({ name: "a" });
  });

  it("the total maximum counts every tree", async () => {
    const t = setup(undefined, { workerCap: 10 }, { workerCapTotal: 3 });
    tree(t);
    t.sessions.set("D", fakeSession("D"));
    expect(await call(t.o, "D", "worker_start", start("a"))).toMatchObject({ name: "a" });
    expect((await call(t.o, "D", "worker_start", start("b"))).error).toMatch(/Total worker limit reached/);
  });

  it("parallel worker_start of two coordinators: one passes per tree", async () => {
    const t = setup(undefined, { workerCap: 1 });
    t.sessions.set("C", fakeSession("C"));
    t.sessions.set("D", fakeSession("D"));
    const rs = await Promise.all([
      call(t.o, "C", "worker_start", wt("a")),
      call(t.o, "C", "worker_start", wt("b")),
      call(t.o, "D", "worker_start", wt("a")),
      call(t.o, "D", "worker_start", wt("b")),
    ]);
    expect(rs.filter((r) => r.error).length).toBe(2);
    for (const r of rs.filter((r) => r.error)) expect(r.error).toMatch(/Maximum workers per tree/);
    const ok = rs.filter((r) => r.name);
    expect(ok.length).toBe(2);
    expect(t.links.entries().map(([, l]) => l.coordinatorId).sort()).toEqual(["C", "D"]);
  });

  it("parallel worker_start at the total maximum: exactly one passes", async () => {
    const t = setup(undefined, { workerCap: 10 }, { workerCapTotal: 1 });
    t.sessions.set("C", fakeSession("C"));
    t.sessions.set("D", fakeSession("D"));
    const rs = await Promise.all([call(t.o, "C", "worker_start", wt("a")), call(t.o, "D", "worker_start", wt("a"))]);
    expect(rs.filter((r) => r.name).length).toBe(1);
    expect(rs.filter((r) => r.error)[0].error).toMatch(/Total worker limit reached/);
  });

  it("worker_send to a closed worker counts its root's tree only", async () => {
    const t = setup(undefined, { workerCap: 1 });
    for (const id of ["C", "A", "B", "D", "E"]) t.sessions.set(id, fakeSession(id, id !== "B" && id !== "E"));
    t.links.set("A", { coordinatorId: "C", name: "a", cwd: "/tmp", port: 1 });
    t.links.set("B", { coordinatorId: "C", name: "b", cwd: "/tmp", port: 1 });
    t.links.set("E", { coordinatorId: "D", name: "e", cwd: "/tmp", port: 1 });
    expect((await call(t.o, "C", "worker_send", { name: "b", text: "hi" })).error).toMatch(/Maximum workers per tree/);
    expect(await call(t.o, "D", "worker_send", { name: "e", text: "hi" })).toMatchObject({ name: "e" });
  });

  it("worker_send to a closed worker checks the children limit", async () => {
    const t = setup(undefined, {}, { maxChildren: 1 });
    t.sessions.set("C", fakeSession("C"));
    t.sessions.set("A", fakeSession("A"));
    t.sessions.set("B", fakeSession("B", false));
    t.links.set("A", { coordinatorId: "C", name: "a", cwd: "/tmp", port: 1 });
    t.links.set("B", { coordinatorId: "C", name: "b", cwd: "/tmp", port: 1 });
    expect((await call(t.o, "C", "worker_send", { name: "b", text: "hi" })).error).toMatch(/Children limit reached/);
    expect(await call(t.o, "C", "worker_send", { name: "a", text: "hi" })).toMatchObject({ name: "a" });
  });

  it("a worker coordinator above its own mode needs the user's card; the card passes it once", async () => {
    const t = setup();
    tree(t, 1);
    const sdk = { name: "orchestration", source: "sdk" };
    const r = await call(t.o, "W1", "worker_start", start("a", { mode: "acceptEdits" }));
    expect(r.error).toMatch(/needs the user's worker_start card/);
    const card = await t.o.permissionCard("W1", "mcp__orchestration__worker_start", start("a", { mode: "acceptEdits" }), sdk);
    card!.onAllow!();
    expect(await call(t.o, "W1", "worker_start", start("a", { mode: "acceptEdits" }))).toMatchObject({ name: "a", mode: "acceptEdits" });
    expect((await call(t.o, "W1", "worker_start", start("a2", { mode: "acceptEdits" }))).error).toMatch(/needs the user's worker_start card/);
  });

  it("the worker_start card of a worker coordinator names its chain", async () => {
    const t = setup(undefined, {}, { maxDepth: 3 });
    tree(t, 2);
    const sdk = { name: "orchestration", source: "sdk" };
    const at = (id: string) => t.o.permissionCard(id, "mcp__orchestration__worker_start", start("x"), sdk);
    expect((await at("W1"))!.title).toMatch(/^Start worker x in default mode.*, started by worker impl$/);
    expect((await at("W2"))!.title).toMatch(/, started by worker impl › rev$/);
    expect((await at("C"))!.title).not.toMatch(/started by/);
  });

  it("events of a worker's worker go to that worker only", async () => {
    const t = setup();
    const [, , W2] = tree(t);
    t.o.observe(W2, turnEnd);
    expect((await call(t.o, "W1", "worker_wait", { timeoutMs: 0 })).events).toHaveLength(1);
    expect((await call(t.o, "C", "worker_wait", { timeoutMs: 0 })).events).toEqual([]);
  });

  it("worker_close of a worker with a running or waiting worker is a tool error naming it", async () => {
    const t = setup();
    const [, , W2] = tree(t);
    W2.state = "running";
    expect((await call(t.o, "C", "worker_close", { name: "impl" })).error).toMatch(/rev/);
    expect(await t.o.userOp("close", "W1")).toMatchObject({ code: "has_workers" });
    W2.state = "idle";
    expect(await call(t.o, "C", "worker_close", { name: "impl" })).toEqual({ name: "impl", closed: true });
  });

  it("worker_close of a running worker stops it again when an ended foreground run still counts (GH-146)", { tags: ["regression"] }, async () => {
    const t = setup();
    const [, w1] = tree(t, 1);
    w1.state = "running";
    w1.works = true;
    let interrupts = 0;
    w1.interrupt = async () => {
      w1.state = "idle";
      if (++interrupts > 1) w1.works = false;
    };
    w1.restartQuery = () => {
      if (w1.works) throw new BackgroundRunningError();
      w1.cli = false;
    };
    expect(await call(t.o, "C", "worker_close", { name: "impl" })).toEqual({ name: "impl", closed: true });
  });

  it("worker_remove of a worker with a descendant at depth 2 is a tool error naming its path", async () => {
    const t = setup(undefined, {}, { maxDepth: 3 });
    const [, , , W3] = tree(t, 3);
    W3.cli = false;
    t.sessions.get("W2").cli = false;
    const r = await call(t.o, "C", "worker_remove", { name: "impl" });
    expect(r.error).toMatch(/rev\/w3/);
    expect(r.error).toMatch(/Remove them first/);
  });

  it("the idle close keeps a worker coordinator whose worker works", () => {
    const t = setup();
    const [, , W2] = tree(t);
    W2.works = true;
    expect(t.o.waitingOnWorkers("W1")).toBe(true);
    W2.works = false;
    expect(t.o.waitingOnWorkers("W1")).toBe(false);
  });

  it("a notice to a worker coordinator without a CLI waits while the cap is reached", async () => {
    const t = setup(undefined, { workerCap: 2 });
    const [, W1, W2] = tree(t);
    W1.cli = false; // impl has no CLI; rev runs: 1 of 2
    t.sessions.set("X", fakeSession("X"));
    t.links.set("X", { coordinatorId: "C", name: "x", cwd: "/tmp", port: 1 }); // cap reached
    t.o.observe(W2, turnEnd);
    await tick();
    expect(t.prompts).toEqual([]);
    t.sessions.get("X").cli = false; // cap freed
    t.o.observe(W2, turnEnd);
    await tick();
    expect(t.prompts.map((p) => p[0])).toEqual(["W1"]);
  });

  it("a notice to a worker coordinator without a CLI is not held by another tree at the cap", async () => {
    const t = setup(undefined, { workerCap: 2 });
    const [, W1, W2] = tree(t);
    W1.cli = false;
    for (const id of ["D", "Y", "Z"]) t.sessions.set(id, fakeSession(id));
    t.links.set("Y", { coordinatorId: "D", name: "y", cwd: "/tmp", port: 1 });
    t.links.set("Z", { coordinatorId: "D", name: "z", cwd: "/tmp", port: 1 });
    t.o.observe(W2, turnEnd);
    await tick();
    expect(t.prompts.map((p) => p[0])).toEqual(["W1"]);
  });

  it("a notice to a worker coordinator without a CLI is held at the total maximum", async () => {
    const t = setup(undefined, { workerCap: 10 }, { workerCapTotal: 2 });
    const [, W1, W2] = tree(t);
    W1.cli = false;
    for (const id of ["D", "Y"]) t.sessions.set(id, fakeSession(id));
    t.links.set("Y", { coordinatorId: "D", name: "y", cwd: "/tmp", port: 1 }); // W2 and Y run: 2 of 2
    t.o.observe(W2, turnEnd);
    await tick();
    expect(t.prompts).toEqual([]);
    t.sessions.delete("Y"); // 1 of 2: room again
    t.o.observe(W2, turnEnd);
    await tick();
    expect(t.prompts.map((p) => p[0])).toEqual(["W1"]);
  });

  it("a /clear during worker_start's awaits: the second cap check counts the tree under the new ID", async () => {
    const t = setup(undefined, { workerCap: 1 });
    t.sessions.set("C", fakeSession("C"));
    t.sessions.set("C2", fakeSession("C2"));
    const b = { id: "C" };
    const ws = t.o.tools(b).find((x) => x.name === "worker_start")!;
    const p = ws.handler(start("a", { agent: "Explore" }) as never, {}) as Promise<any>; // passes the first check, then awaits the agent list
    t.o.handOver("C", "C2");
    b.id = "C2";
    expect(await call(t.o, "C2", "worker_start", start("b"))).toMatchObject({ name: "b" });
    expect((await p).isError).toBe(true);
    expect(t.links.entries().filter(([, l]) => l.coordinatorId === "C2").length).toBe(1);
  });

  it("a /clear during worker_send's await: the cap check counts the tree under the new ID", async () => {
    const t = setup(undefined, { workerCap: 1 });
    for (const id of ["C", "C2", "A", "B"]) t.sessions.set(id, fakeSession(id, id !== "B"));
    t.links.set("A", { coordinatorId: "C", name: "a", cwd: "/tmp", port: 1 });
    t.links.set("B", { coordinatorId: "C", name: "b", cwd: "/tmp", port: 1 });
    const b = { id: "C" };
    const send = t.o.tools(b).find((x) => x.name === "worker_send")!;
    const p = send.handler({ name: "b", text: "hi" } as never, {}) as Promise<any>;
    t.o.handOver("C", "C2");
    b.id = "C2";
    const r = await p;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/Maximum workers per tree/);
  });

  it("/clear of a worker coordinator moves its workers and its own link", () => {
    const t = setup();
    tree(t);
    t.sessions.set("W1b", fakeSession("W1b"));
    t.o.handOver("W1", "W1b");
    expect(t.links.get("W2")?.coordinatorId).toBe("W1b");
    expect(t.links.get("W1b")).toMatchObject({ coordinatorId: "C", name: "impl" });
    expect(t.links.get("W1")?.coordinatorId).toBeUndefined();
  });
});

describe("worker tree: agent types", () => {
  it("agent is resolved, saved in the link and listed; an exact agent name wins over a suffix match", async () => {
    const t = setup();
    t.sessions.set("C", fakeSession("C"));
    {
      const r = await call(t.o, "C", "worker_start", start("impl", { agent: "implementer" }));
      expect(r).toMatchObject({ name: "impl", agent: "orchestration:implementer" });
      expect(t.links.get(r.sessionId)?.agent).toBe("orchestration:implementer");
      const list = await call(t.o, "C", "worker_list");
      expect(list.workers[0]).toMatchObject({ name: "impl", agent: "orchestration:implementer" });
    }
    {
      expect(await call(t.o, "C", "worker_start", start("e", { agent: "Explore" }))).toMatchObject({ agent: "Explore" });
    }
  });





  it("an invalid agent name (a b;c) is refused before any lookup", async () => {
    const t = setup();
    t.sessions.set("C", fakeSession("C"));
    expect((await call(t.o, "C", "worker_start", start("x", { agent: "a b;c" }))).error).toMatch(/agent must be an agent type name/);
    expect(t.agentCalls).toEqual([]);
  });

  it("an unknown agent type is a tool error listing the agent types, nothing starts; an ambiguous bare agent name is a tool error naming the candidates; a failed agent lookup is a tool error and starts nothing", async () => {
    const t = setup();
    t.sessions.set("C", fakeSession("C"));
    {
      const r = await call(t.o, "C", "worker_start", start("x", { agent: "nope" }));
      expect(r.error).toMatch(/Unknown agent type nope/);
      expect(r.error).toMatch(/orchestration:reviewer/);
      expect(t.created).toEqual([]);
      expect(t.links.entries()).toEqual([]);
    }
    {
      const r = await call(t.o, "C", "worker_start", start("x", { agent: "dup" }));
      expect(r.error).toMatch(/ambiguous/);
      expect(r.error).toMatch(/a:dup/);
      expect(r.error).toMatch(/b:dup/);
      expect(t.created).toEqual([]);
    }
    {
      t.agentBox.fail = "timeout";
      expect((await call(t.o, "C", "worker_start", start("x", { agent: "implementer" }))).error).toMatch(/could not be read/);
      expect(t.created).toEqual([]);
    }
  });

  it("an explicit model wins over the agent type; without model the worker gets none", async () => {
    const t = setup();
    t.sessions.set("C", fakeSession("C"));
    await call(t.o, "C", "worker_start", start("a", { agent: "implementer", model: "sonnet" }));
    await call(t.o, "C", "worker_start", start("b", { agent: "implementer" }));
    expect(t.created[0]!.init.model).toBe("sonnet");
    expect(t.created[1]!.init.model).toBeUndefined();
  });

  it("agent lookup runs in the target folder; a new branch looks in the project", async () => {
    const t = setup();
    t.sessions.set("C", fakeSession("C"));
    await call(t.o, "C", "worker_start", start("a", { agent: "implementer" }));
    await call(t.o, "C", "worker_start", { name: "b", project: "/repo", branch: "feat", prompt: "go", agent: "implementer" });
    expect(t.agentCalls).toEqual(["/tmp", "/repo"]);
  });

  it("an agent check failure does not count a worker; limits are checked after it", async () => {
    const t = setup(undefined, {}, { maxChildren: 1 });
    t.sessions.set("C", fakeSession("C"));
    expect(await call(t.o, "C", "worker_start", start("a", { agent: "implementer" }))).toMatchObject({ name: "a" });
    expect((await call(t.o, "C", "worker_start", start("b", { agent: "implementer" }))).error).toMatch(/Children limit reached/);
  });

  it("the card names the agent type; /clear keeps the agent in the moved link", async () => {
    const t = setup();
    tree(t, 1);
    t.links.set("W1", { agent: "orchestration:reviewer" });
    const sdk = { name: "orchestration", source: "sdk" };
    const card = await t.o.permissionCard("C", "mcp__orchestration__worker_start", start("rev", { agent: "orchestration:reviewer" }), sdk);
    expect(card!.title).toMatch(/^Start worker rev as orchestration:reviewer in default mode/);
    t.sessions.set("W1b", fakeSession("W1b"));
    t.o.handOver("W1", "W1b");
    expect(t.links.get("W1b")?.agent).toBe("orchestration:reviewer");
    expect(t.links.get("W1")?.agent).toBeUndefined();
  });
});

describe("worker tree: list and read", () => {
  it("worker_list tree lists every descendant with its coordinator and depth", async () => {
    const t = setup();
    tree(t);
    const flat = await call(t.o, "C", "worker_list");
    expect(flat.workers.map((w: any) => w.name)).toEqual(["impl"]);
    const all = await call(t.o, "C", "worker_list", { tree: true });
    expect(all.workers.map((w: any) => [w.name, w.path, w.coordinator, w.depth])).toEqual([
      ["impl", "impl", undefined, 1],
      ["rev", "impl/rev", "impl", 2],
    ]);
  });

  it("worker_read pages a reply of a descendant by path", async () => {
    const t = setup();
    const [, , rev] = tree(t);
    const text = "q".repeat(20_000);
    rev.subscribe = (_from: number, fn: (e: any) => void) => {
      fn({ part: { type: "assistant_text", id: "m:0", text } });
      return () => {};
    };
    const p1 = await call(t.o, "C", "worker_read", { name: "impl/rev", part: "m:0", offset: 0 });
    expect(p1).toMatchObject({ name: "impl/rev", part: "m:0", offset: 0, total: 20_000, nextOffset: 16_000 });
    const p2 = await call(t.o, "C", "worker_read", { name: "impl/rev", part: "m:0", offset: p1.nextOffset });
    expect(p2.nextOffset).toBeUndefined();
    expect(p1.text + p2.text).toBe(text);
    expect((await call(t.o, "C", "worker_read", { name: "impl/rev", part: "x" })).error).toMatch(/no reply part/);
  });

  it("worker_read takes a descendant path; an unknown segment names it", async () => {
    const t = setup();
    tree(t);
    expect(await call(t.o, "C", "worker_read", { name: "impl/rev" })).toMatchObject({ name: "impl/rev", state: "idle" });
    expect((await call(t.o, "C", "worker_read", { name: "impl/zz" })).error).toMatch(/zz is not a worker of impl/);
    expect((await call(t.o, "C", "worker_read", { name: "nope/rev" })).error).toMatch(/nope is not a worker of you/);
  });

  it("the other worker tools refuse a path", async () => {
    const t = setup();
    tree(t);
    const args = { name: "impl/rev", text: "x" };
    for (const tool of ["worker_send", "worker_stop", "worker_close", "worker_remove"]) {
      const r = await call(t.o, "C", tool, args);
      expect(r.error, tool).toMatch(/Invalid input/);
    }
  });

});

describe("worker tree: limits are refused before the card", () => {
  const sdk = { name: "orchestration", source: "sdk" };
  const pre = (t: ReturnType<typeof setup>, id: string, input: object = start("x"), tool = "mcp__orchestration__worker_start") => t.o.preflight(id, tool, input as never, sdk);

  it("preflight names the depth limit, the children limit and the worker cap; none when under them", () => {
    const one = setup(undefined, { workerCap: 10 }, { maxChildren: 1 });
    tree(one); // C <- W1 <- W2, maxDepth 2
    expect(pre(one, "W2")).toMatch(/tree depth limit reached/);
    expect(pre(one, "C")).toMatch(/Children limit reached/); // W1 is C's live child
    const t = setup(undefined, { workerCap: 2 });
    tree(t);
    expect(pre(t, "C")).toMatch(/Maximum workers per tree/); // W1 and W2 run
    t.sessions.set("D", fakeSession("D"));
    expect(pre(t, "D")).toBeUndefined(); // another tree
    t.settings.workerCap = 10;
    expect(pre(t, "C")).toBeUndefined();
    expect(pre(t, "W1")).toBeUndefined();
  });

  it("preflight ignores other tools and other servers", () => {
    const t = setup(undefined, {}, { maxDepth: 1 });
    tree(t, 1);
    expect(pre(t, "W1", start("x"), "mcp__orchestration__worker_list")).toBeUndefined();
    expect(t.o.preflight("W1", "mcp__orchestration__worker_start", start("x") as never, { name: "other", source: "stdio" })).toBeUndefined();
  });

  it("the handler repeats the refusal for a call that preflight refused, even if the limit lifted meanwhile", async () => {
    const t = setup(undefined, {}, { maxDepth: 1 });
    tree(t, 1);
    const msg = pre(t, "W1", start("x"));
    expect(msg).toMatch(/tree depth limit reached/);
    t.links.delete(["W1"]); // lifted between the refusal and the call: W1 is a root now
    expect((await call(t.o, "W1", "worker_start", start("x"))).error).toBe(msg);
    expect(await call(t.o, "W1", "worker_start", start("x"))).toMatchObject({ name: "x" }); // one-shot
  });

  it("the cheap limits are checked before the agent lookup starts a CLI", async () => {
    const t = setup(undefined, {}, { maxDepth: 1 });
    tree(t, 1);
    expect((await call(t.o, "W1", "worker_start", start("x", { agent: "implementer" }))).error).toMatch(/tree depth limit reached/);
    expect(t.agentCalls).toEqual([]);
    const full = setup(undefined, {}, { maxChildren: 1 });
    full.sessions.set("C", fakeSession("C"));
    await call(full.o, "C", "worker_start", start("a"));
    expect((await call(full.o, "C", "worker_start", start("b", { agent: "implementer" }))).error).toMatch(/Children limit reached/);
    expect(full.agentCalls).toEqual([]);
  });
});

describe("worker tree: remove of a parent", () => {
  it("worker_remove of a worker with any worker below it, live or not, is refused until they are removed", async () => {
    const t = setup(undefined, {}, { maxDepth: 3 });
    const [, , W2] = tree(t, 2);
    W2.cli = false;
    const r = await call(t.o, "C", "worker_remove", { name: "impl" });
    expect(r.error).toMatch(/has workers below it: rev/);
    expect(await t.o.userOp("remove", "W1")).toMatchObject({ code: "has_workers" });
    expect(await call(t.o, "W1", "worker_remove", { name: "rev" })).toEqual({ name: "rev", removed: true });
    expect(await call(t.o, "C", "worker_remove", { name: "impl" })).toEqual({ name: "impl", removed: true });
  });
});

describe("worker tree: a busy tree holds its workers and worktrees (GH-663)", { tags: ["regression"] }, () => {
  const inDir = (cwd: string, p: string) => cwd === p || cwd.startsWith(`${p}/`);

  it("web remove of a closed worker is refused while its coordinator tree is busy; the tool keeps working", async () => {
    const t = setup(undefined, {}, { maxDepth: 3 });
    const [C, W1] = tree(t, 1);
    W1.cli = false;
    C.works = true;
    expect(await t.o.userOp("remove", "W1")).toMatchObject({ code: "coordinator_busy" });
    expect(t.removed).toEqual([]);
    expect(await call(t.o, "C", "worker_remove", { name: "impl" })).toEqual({ name: "impl", removed: true });
    // the same web remove once the coordinator is idle
    const u = setup(undefined, {}, { maxDepth: 3 });
    const [, V1] = tree(u, 1);
    V1.cli = false;
    expect(await u.o.userOp("remove", "W1")).toBeUndefined();
  });

  it("holdIn reports a worktree whose worker is idle while its coordinator or a sibling works", () => {
    const t = setup(undefined, {}, { maxDepth: 3 });
    const [C, W1, W2] = tree(t, 2);
    t.links.set("W1", { coordinatorId: "C", name: "impl", cwd: "/wt/a", port: 1 });
    W1.cli = false;
    expect(t.o.holdIn("/wt/a", inDir)).toBeUndefined();
    C.state = "running";
    expect(t.o.holdIn("/wt/a", inDir)).toEqual({ id: "W1", name: "impl" });
    C.state = "idle";
    W2.works = true; // below W1: same tree
    expect(t.o.holdIn("/wt/a", inDir)).toEqual({ id: "W1", name: "impl" });
    expect(t.o.holdIn("/wt/other", inDir)).toBeUndefined();
  });

  it("a coordinator session located in the worktree is held while its worker runs elsewhere", () => {
    const t = setup(undefined, {}, { maxDepth: 3 });
    const [C, W1] = tree(t, 1);
    C.cwd = "/wt/support";
    W1.state = "running";
    expect(t.o.holdIn("/wt/support", inDir)).toEqual({ id: "C", name: "" });
  });
});

describe("worker tree: a refusal nobody consumed", () => {
  const sdk = { name: "orchestration", source: "sdk" };
  const pre = (t: ReturnType<typeof setup>, id: string, name = "x") => t.o.preflight(id, "mcp__orchestration__worker_start", start(name) as never, sdk);

  it("a later preflight that passes clears the stored refusal, so the approved call starts", async () => {
    const t = setup(undefined, {}, { maxDepth: 1 });
    tree(t, 1);
    expect(pre(t, "W1")).toMatch(/tree depth limit reached/); // the turn stops before the tool runs
    t.links.delete(["W1"]); // limit lifted (W1 is a root now); the user approves a card for the same call
    expect(pre(t, "W1")).toBeUndefined();
    expect(await call(t.o, "W1", "worker_start", start("x"))).toMatchObject({ name: "x" });
  });

  it("an unconsumed refusal expires", async () => {
    vi.useFakeTimers();
    try {
      const t = setup(undefined, {}, { maxDepth: 1 });
      tree(t, 1);
      expect(pre(t, "W1")).toMatch(/tree depth limit reached/);
      t.links.delete(["W1"]);
      vi.setSystemTime(Date.now() + 60_000);
      expect(await call(t.o, "W1", "worker_start", start("x"))).toMatchObject({ name: "x" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("the web app's close and remove messages fit the action", async () => {
    const t = setup(undefined, {}, { maxDepth: 3 });
    const [, , W2] = tree(t, 2);
    W2.state = "running";
    expect((await t.o.userOp("close", "W1"))!.message).toMatch(/running or waiting workers.*close it/);
    expect(await t.o.userOp("remove", "W1")).toMatchObject({ code: "coordinator_busy" }); // GH-663: a busy tree comes first
    W2.state = "idle";
    expect(await t.o.userOp("remove", "W1")).toMatchObject({ code: "has_workers" });
    expect((await t.o.userOp("remove", "W1"))!.message).toMatch(/remove them first/);
  });
});
