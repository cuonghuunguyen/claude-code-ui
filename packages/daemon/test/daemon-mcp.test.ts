// @module-tag user-visible
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createDaemonMcp, DAEMON_SERVER, ToolError, type DaemonToolGroup } from "../src/daemon-mcp.ts";

const SDK = { name: DAEMON_SERVER, source: "sdk" };
function group(over: Partial<DaemonToolGroup> = {}): DaemonToolGroup {
  return {
    id: "demo",
    enabled: () => true,
    instructions: "Demo tools.",
    timeoutMs: 90_000,
    tools: [
      { name: "demo_read", description: "read", shape: { n: z.number() }, permission: "allow", run: async (ctx, a: { n: number }) => ({ n: a.n, cwd: ctx.cwd, session: ctx.sessionId }) },
      {
        name: "demo_run",
        description: "run",
        shape: {},
        permission: "ask",
        title: (_c, input) => (input.fail ? undefined : `Run ${String(input.what)}`),
        batch: (_c, input) => (Array.isArray(input.many) ? { key: "many", rows: input.many.map((id: string) => ({ id, label: id })) } : undefined),
        run: async () => {
          throw new ToolError("busy");
        },
      },
    ],
    ...over,
  };
}
const make = (groups: DaemonToolGroup[], session: (id: string) => { cwd: string } | undefined = () => ({ cwd: "/p" })) => createDaemonMcp({ groups, session });

describe("createDaemonMcp", () => {
  it("serves one claude-ui server with the instructions of the enabled groups only", () => {
    const mcp = make([group(), group({ id: "off", enabled: () => false, instructions: "Off." }), group({ id: "two", instructions: "Two.", tools: [] })]);
    const servers = mcp.mcpServers("s")!;
    expect(Object.keys(servers)).toEqual([DAEMON_SERVER]);
    expect(servers[DAEMON_SERVER]!.type).toBe("sdk");
    expect(mcp.mcpServerFor("s")).toBeDefined();
  });
  it("a server name other than claude-ui keys the server, the policy and the card only on that name (Assistant)", async () => {
    const mcp = createDaemonMcp({ name: "assistant", groups: [group()], session: () => ({ cwd: "/p" }) });
    expect(Object.keys(mcp.mcpServers("s")!)).toEqual(["assistant"]);
    const own = { name: "assistant", source: "sdk" };
    expect(mcp.toolPolicy("mcp__assistant__demo_read", own)).toBe("allow");
    expect(mcp.toolPolicy("mcp__assistant__demo_run", own)).toBeUndefined();
    expect(mcp.toolPolicy("mcp__claude-ui__demo_read", SDK)).toBeUndefined();
    expect(mcp.toolPolicy("mcp__assistant__demo_read", { name: "assistant", source: "user" })).toBeUndefined();
    expect(await mcp.permissionCard("s", "mcp__assistant__demo_run", { what: "x" }, own)).toEqual({ input: { what: "x" }, title: "Run x" });
  });
  it("a group with engines [claude] and no tools is in the Claude server only; the OpenCode route skips it (GH-718)", async () => {
    const only = group({ id: "fork", instructions: "Fork rules.", tools: [], engines: ["claude"] });
    const instructions = async (server: { connect: (t: never) => Promise<void> }) => {
      const [a, b] = InMemoryTransport.createLinkedPair();
      await server.connect(a as never);
      const c = new Client({ name: "t", version: "1" });
      await c.connect(b);
      return c.getInstructions() ?? "";
    };
    const alone = make([only]);
    expect(await instructions(alone.mcpServers("s")![DAEMON_SERVER]!.instance as never)).toBe("Fork rules.");
    expect(alone.mcpServerFor("s")).toBeUndefined();
    // OpenCode asks which servers to attach: a Claude-only group alone gives it none.
    expect(alone.mcpServers("s", "opencode")).toBeUndefined();
    const mixed = make([group(), only]);
    expect(await instructions(mixed.mcpServers("s")![DAEMON_SERVER]!.instance as never)).toContain("Fork rules.");
    expect(await instructions(mixed.mcpServerFor("s") as never)).toBe("Demo tools.");
    expect(make([{ ...only, enabled: () => false }]).mcpServers("s")).toBeUndefined();
  });
  it("a tool with alwaysLoad is listed with _meta anthropic/alwaysLoad; the others are not", { tags: ["regression"] }, async () => {
    const g = group({ tools: [{ name: "first", description: "d", shape: {}, permission: "allow", alwaysLoad: true, run: async () => "ok" }, { name: "second", description: "d", shape: {}, permission: "allow", run: async () => "ok" }] });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await make([g]).mcpServerFor("s")!.connect(a);
    const c = new Client({ name: "t", version: "1" });
    await c.connect(b);
    const listed = Object.fromEntries((await c.listTools()).tools.map((t) => [t.name, t._meta?.["anthropic/alwaysLoad"]]));
    expect(listed).toEqual({ first: true, second: undefined });
  });
  it("serves nothing while no group is enabled (read at each call)", () => {
    let on = false;
    const mcp = make([group({ enabled: () => on })]);
    expect(mcp.mcpServers("s")).toBeUndefined();
    expect(mcp.mcpServerFor("s")).toBeUndefined();
    on = true;
    expect(mcp.mcpServers("s")).toBeDefined();
  });

  it("toolPolicy allows an allow-tool of the sdk server only", () => {
    const mcp = make([group()]);
    expect(mcp.toolPolicy("mcp__claude-ui__demo_read", SDK)).toBe("allow");
    expect(mcp.toolPolicy("mcp__claude-ui__demo_run", SDK)).toBeUndefined();
    expect(mcp.toolPolicy("mcp__claude-ui__unknown", SDK)).toBeUndefined();
    // A user-configured server of the same name gets no policy.
    expect(mcp.toolPolicy("mcp__claude-ui__demo_read", { name: DAEMON_SERVER, source: "project" })).toBeUndefined();
    expect(mcp.toolPolicy("mcp__orchestration__demo_read", { name: "orchestration", source: "sdk" })).toBeUndefined();
  });
  it("a tool of a disabled group is not allowed", () => {
    expect(make([group({ enabled: () => false })]).toolPolicy("mcp__claude-ui__demo_read", SDK)).toBeUndefined();
  });

  it("permissionCard gives the title of an ask-tool and keeps the input", async () => {
    const mcp = make([group()]);
    expect(await mcp.permissionCard("s", "mcp__claude-ui__demo_run", { what: "x" }, SDK)).toEqual({ input: { what: "x" }, title: "Run x" });
    expect(await mcp.permissionCard("s", "mcp__claude-ui__demo_run", { fail: true }, SDK)).toBeUndefined();
    expect(await mcp.permissionCard("s", "mcp__claude-ui__demo_read", {}, SDK)).toBeUndefined();
    expect(await mcp.permissionCard("s", "mcp__claude-ui__demo_run", { what: "x" }, { name: DAEMON_SERVER, source: "user" })).toBeUndefined();
  });

  it("permissionCard carries a batch tool's rows", async () => {
    const mcp = make([group()]);
    expect(await mcp.permissionCard("s", "mcp__claude-ui__demo_run", { what: "x", many: ["a", "b"] }, SDK)).toEqual({ input: { what: "x", many: ["a", "b"] }, title: "Run x", batch: { key: "many", rows: [{ id: "a", label: "a" }, { id: "b", label: "b" }] } });
  });

  it("openCodeRules: allow-tools allow, ask-tools take the mode's action", () => {
    const mcp = make([group()]);
    expect(mcp.openCodeRules("claude-ui-abc", "ask")).toEqual([
      { permission: "claude-ui-abc_demo_read", pattern: "*", action: "allow" },
      { permission: "claude-ui-abc_demo_run", pattern: "*", action: "ask" },
    ]);
    expect(mcp.openCodeRules("claude-ui-abc", "allow")[1]!.action).toBe("allow");
  });
  it("timeoutMs is the longest of the enabled groups, at least a minute", () => {
    expect(make([group({ timeoutMs: 150_000 }), group({ id: "b", timeoutMs: 1 })]).timeoutMs()).toBe(150_000);
    expect(make([group({ enabled: () => false })]).timeoutMs()).toBe(60_000);
  });

  describe("tool calls over MCP", () => {
    async function client(mcp: ReturnType<typeof make>) {
      const [a, b] = InMemoryTransport.createLinkedPair();
      await mcp.mcpServerFor("s")!.connect(a);
      const c = new Client({ name: "t", version: "1" });
      await c.connect(b);
      return c;
    }
    const text = (r: unknown) => (r as { content: { text: string }[] }).content[0]!.text;
    it("runs a tool with the session's folder, checks the input, maps a ToolError to a tool error", async () => {
      const c = await client(make([group()]));
      expect(JSON.parse(text(await c.callTool({ name: "demo_read", arguments: { n: 2 } })))).toEqual({ n: 2, cwd: "/p", session: "s" });
      const bad = (await c.callTool({ name: "demo_read", arguments: { n: "x" } })) as { isError?: boolean };
      expect(bad.isError).toBe(true);
      const err = (await c.callTool({ name: "demo_run", arguments: {} })) as { isError?: boolean };
      expect(err.isError).toBe(true);
      expect(text(err)).toBe("busy");
    });
    it("an unexpected error is logged and returned as a tool error", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const boom = group({ tools: [{ name: "boom", description: "d", shape: {}, permission: "allow", run: async () => Promise.reject(new Error("kaput")) }] });
      const r = (await (await client(make([boom]))).callTool({ name: "boom", arguments: {} })) as { isError?: boolean };
      expect(r.isError).toBe(true);
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
    });
    it("passes the calling tool_use id (_meta claudecode/toolUseId) and the abort signal to the tool's ctx", async () => {
      let seen: { toolUseId?: string; signal?: AbortSignal } = {};
      const g = group({ tools: [{ name: "who", description: "d", shape: {}, permission: "allow", run: async (ctx) => ((seen = ctx), "ok") }] });
      const c = await client(make([g]));
      await c.callTool({ name: "who", arguments: {}, _meta: { "claudecode/toolUseId": "toolu_42" } });
      expect(seen.toolUseId).toBe("toolu_42");
      expect(seen.signal).toBeInstanceOf(AbortSignal);
      await c.callTool({ name: "who", arguments: {} });
      expect(seen.toolUseId).toBeUndefined();
      await c.callTool({ name: "who", arguments: {}, _meta: { "claudecode/toolUseId": 7 } });
      expect(seen.toolUseId).toBeUndefined();
    });
    it("a gone session gives a tool error", async () => {
      const r = (await (await client(make([group()], () => undefined))).callTool({ name: "demo_read", arguments: { n: 1 } })) as { isError?: boolean };
      expect(r.isError).toBe(true);
    });
  });
});

// GH-1465: the Scheduled task tools of a normal session.
describe("a group per session and tools that always ask", () => {
  const run = vi.fn(async (ctx: { sessionId: string }) => ({ session: ctx.sessionId }));
  const make2 = () =>
    make([group({ enabled: (id) => id !== "barred", tools: [{ name: "demo_add", description: "add", shape: {}, permission: "ask", alwaysAsk: true, title: () => "Add", refuse: ({ sessionId }) => (sessionId === "side" ? "Not on a Side." : undefined), run }] })]);
  const linked = async (mcp: ReturnType<typeof make2>, id: string) => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    await (mcp.mcpServers(id)![DAEMON_SERVER]!.instance as unknown as { connect(t: never): Promise<void> }).connect(a as never);
    const c = new Client({ name: "t", version: "1" });
    await c.connect(b);
    const call = async () => ((await c.callTool({ name: "demo_add", arguments: {} })).content as { text: string }[])[0]!.text;
    return { c, call };
  };

  it("has no server, card or rule for a session without the group", async () => {
    const mcp = make2();
    expect(mcp.mcpServers("barred")).toBeUndefined();
    expect(mcp.toolsFor("barred", "claude")).toEqual([]);
    expect(await mcp.permissionCard("barred", "mcp__claude-ui__demo_add", {}, SDK)).toBeUndefined();
  });

  it("marks the tool for the CLI, saves no rule and asks OpenCode in bypass", { tags: ["contract"] }, async () => {
    const mcp = make2();
    const { c } = await linked(mcp, "s");
    expect((await c.listTools()).tools[0]!._meta).toMatchObject({ "anthropic/requiresUserInteraction": true });
    expect(mcp.toolPolicy("mcp__claude-ui__demo_add", SDK)).toBe("no_rules");
    expect(mcp.alwaysAsks("mcp__claude-ui__demo_add", SDK)).toBe(true);
    expect((["ask", "allow", "deny"] as const).map((a) => mcp.openCodeRules("s", a)[0]!.action)).toEqual(["ask", "ask", "deny"]);
  });

  it("returns a refused call as a tool error and gives its text before the card", async () => {
    const mcp = make2();
    run.mockClear();
    expect(await (await linked(mcp, "side")).call()).toBe("Not on a Side.");
    expect(run).not.toHaveBeenCalled();
    expect(mcp.preflight("side", "mcp__claude-ui__demo_add", SDK)).toBe("Not on a Side.");
    expect(mcp.preflight("s", "mcp__claude-ui__demo_add", SDK)).toBeUndefined();
  });

  it("calls as the new session once /clear moved the running server", { tags: ["regression"] }, async () => {
    const mcp = make2();
    const { call } = await linked(mcp, "old");
    mcp.handOver("old", "new");
    expect(await call()).toContain('"new"');
  });
});
