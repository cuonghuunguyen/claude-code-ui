// @module-tag user-visible
import { describe, expect, it } from "vitest";
import type { ConfigCapabilities, McpServerInfo } from "@claude-ui/protocol";
import { actionsFor, buildAdd, canRemove, errorLine, groupServers, paletteOrder, removeGap, safeAuthUrl, scopeLabel, statusLabel, type AddForm } from "./mcp.ts";

const s = (name: string, status: string, scope?: string, type = "stdio", extra: Partial<McpServerInfo> = {}): McpServerInfo => ({ name, status, scope, config: { type }, ...extra });

describe("MCP servers dialog logic", () => {
  it("opens only https sign-in pages, or http on this machine", () => {
    for (const ok of ["https://auth.example/x?state=1", "http://localhost:3000/cb", "http://127.0.0.1/cb", "http://[::1]:8/cb"]) expect(safeAuthUrl(ok)).toBe(true);
    for (const bad of ["http://auth.example/x", "javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "not a url", "http://localhost.evil.example/"]) expect(safeAuthUrl(bad)).toBe(false);
  });

  it("groups by scope in the extension's order, unknown scopes last, names sorted, filtered by name", () => {
    const servers = [s("b", "connected", "user"), s("z", "failed", "dynamic"), s("a", "connected", "user"), s("p", "pending", "project"), s("c", "connected", "claudeai"), s("l", "connected", "local"), s("n", "connected")];
    expect(groupServers(servers).map(([g, l]) => [scopeLabel(g), l.map((x) => x.name)])).toEqual([
      ["Project", ["p"]],
      ["Local", ["l"]],
      ["User", ["a", "b"]],
      ["claude.ai", ["c"]],
      ["dynamic", ["z"]],
      ["other", ["n"]],
    ]);
    expect(groupServers(servers, "A").map(([g, l]) => [g, l.map((x) => x.name)])).toEqual([["user", ["a"]]]);
    expect(groupServers(servers, "nothing")).toEqual([]);
  });

  it("offers the actions the status allows", () => {
    expect(actionsFor(s("x", "connected", "user", "http"))).toEqual(["reconnect", "clearAuth", "disable"]);
    expect(actionsFor(s("x", "connected", "user", "stdio"))).toEqual(["reconnect", "disable"]);
    expect(actionsFor(s("x", "connected", "claudeai", "claudeai-proxy"))).toEqual(["reconnect", "disable"]);
    expect(actionsFor(s("x", "needs-auth", "user", "sse"))).toEqual(["authenticate", "disable"]);
    expect(actionsFor(s("x", "needs-auth", "claudeai", "claudeai-proxy"))).toEqual(["authenticate", "disable"]);
    expect(actionsFor(s("x", "failed", "user", "http"))).toEqual(["authenticate", "reconnect", "disable"]);
    expect(actionsFor(s("x", "failed", "project", "stdio"))).toEqual(["reconnect", "disable"]);
    expect(actionsFor(s("x", "failed", "user", "http"), true)).toEqual([]);
    // Codex says of each server whether a sign-in is missing: one that is unreachable offers none.
    const known: ConfigCapabilities = { mcpScopes: ["user"], mcpTransports: ["stdio", "http"], skillStates: [], mcpAuthKnown: true, gaps: {} };
    expect(actionsFor(s("x", "failed", "user", "http"), false, known)).toEqual(["reconnect", "disable"]);
    expect(actionsFor(s("x", "needs-auth", "user", "http"), false, known)).toEqual(["authenticate", "disable"]);
    expect(actionsFor(s("x", "disabled", "user"))).toEqual(["enable"]);
    expect(actionsFor(s("x", "pending", "user"))).toEqual(["disable"]);
    expect(actionsFor(s("x", "pending", "user"), true)).toEqual([]);
  });

  it("offers for an Engine that writes only its user configuration no change of another server, with the reason, and no clear-authentication", () => {
    const caps = { mcpScopes: ["user" as const], mcpTransports: [], skillStates: [], gaps: { mcpClearAuth: "no clear", mcpReadOnly: "only yours" } };
    expect(actionsFor(s("x", "connected", "user", "http"), false, caps)).toEqual(["reconnect", "disable"]);
    expect(removeGap(s("x", "connected", "user"), caps)).toBeUndefined();
    for (const x of [s("x", "connected", "project", "http"), s("x", "connected", "managed"), s("x", "connected", "dynamic", "stdio", { source: "plugin" })]) {
      expect(actionsFor(x, false, caps)).toEqual(["reconnect"]);
      expect(removeGap(x, caps)).toBe("only yours");
    }
    expect(actionsFor(s("x", "needs-auth", "project", "http"), false, caps)).toEqual(["authenticate"]);
    for (const status of ["disabled", "pending", "unchecked"]) expect(actionsFor(s("x", status, "project"), false, caps)).toEqual([]);
    expect(statusLabel("unchecked")).toBe("Not checked");
  });

  it("offers Remove only for local, user and project servers that no plugin owns", () => {
    expect(["local", "user", "project", "claudeai", "managed", "enterprise", "dynamic", undefined].map((scope) => canRemove(s("x", "connected", scope)))).toEqual([true, true, true, false, false, false, false, false]);
    expect(canRemove(s("x", "connected", "user", "stdio", { source: "plugin" }))).toBe(false);
  });

  it("shows the first line of a server error without tags, cut at 200 characters", () => {
    expect(errorLine("<b>Connection</b> closed\nstack")).toBe("Connection closed");
    expect(errorLine("x".repeat(250))).toBe(`${"x".repeat(200)}…`);
  });

  it("validates the add form with line numbers", () => {
    const f: AddForm = { name: "tools", transport: "stdio", command: " npx ", args: "-y\n\n pkg ", env: " A = 1 \n\nB=x=y", url: "", headers: "" };
    expect(buildAdd(f)).toEqual({ name: "tools", config: { transport: "stdio", command: "npx", args: ["-y", "pkg"], env: ["A=1", "B=x=y"] } });
    expect(buildAdd({ ...f, name: " " })).toEqual({ error: "Enter a server name." });
    expect(buildAdd({ ...f, name: "a b" })).toEqual({ error: "a b is not a valid name: use only letters, digits, - and _." });
    expect(buildAdd({ ...f, command: "" })).toEqual({ error: "Enter a command." });
    expect(buildAdd({ ...f, env: "A=1\n\nnovalue" })).toEqual({ error: "Line 3: write environment variables as KEY=value." });
    const h: AddForm = { ...f, transport: "http", url: " https://x/mcp ", headers: "Authorization: Bearer t\n" };
    expect(buildAdd(h)).toEqual({ name: "tools", config: { transport: "http", url: "https://x/mcp", headers: ["Authorization: Bearer t"] } });
    expect(buildAdd({ ...h, transport: "sse", url: "" })).toEqual({ error: "Enter a URL." });
    expect(buildAdd({ ...h, headers: "ok: 1\n: no" })).toEqual({ error: 'Line 2: write headers as Name: value.' });
  });

  it("orders palette rows needs-auth first", () => {
    expect(paletteOrder([s("a", "connected"), s("z", "needs-auth"), s("b", "failed")]).map((x) => x.name)).toEqual(["z", "a", "b"]);
  });
});
