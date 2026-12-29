// @module-tag user-visible
// @vitest-environment jsdom
import { mount, unmount } from "svelte";
import { ALL_CAPABILITIES, type EngineCapabilities, type McpListResult, type OpenCodeProvidersResult, type OpenCodeStatus } from "@claude-ui/protocol";
import { afterEach, expect, it } from "vitest";
import StatusDialog from "./status-dialog.svelte";
import { q, settle } from "./dialog-test-utils.ts";

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

const OPENCODE: EngineCapabilities = { ...ALL_CAPABILITIES, providers: true };
const status: OpenCodeStatus = { state: "running", version: "1.19.5", major: 1, path: "/usr/bin/opencode" };
const servers: McpListResult = { servers: [{ name: "github", status: "connected" }, { name: "docs", status: "failed" }] };
const providers: OpenCodeProvidersResult = {
  providers: [
    { id: "a", name: "Acme AI", connected: true, source: "api", methods: [] },
    { id: "b", name: "Other", connected: false, methods: [] },
  ],
};

const sent: { type: string }[] = [];
async function render(answers: Record<string, unknown>, caps: EngineCapabilities = OPENCODE) {
  const request = async (m: { type: string }) => {
    sent.push(m);
    const a = answers[m.type];
    if (a instanceof Error) throw a;
    return a;
  };
  app = mount(StatusDialog as never, { target: document.body, props: { open: true, cwd: "/p", sessionId: "s", caps, engine: caps === OPENCODE ? "opencode" : "claude", model: "Opus", mode: "plan", request, onClose: () => {} } });
  await settle();
  return q("status-dialog")!;
}

it("shows the OpenCode version, each MCP server with its status and the connected providers; a failed section shows its error and the others still render", async () => {
  const dialog = await render({ "opencode.status": status, "mcp.list": servers, "opencode.providers": providers });
  expect(dialog.textContent).toContain("OpenCode 1.19.5 · running");
  expect(dialog.textContent).toContain("/usr/bin/opencode");
  expect(q("status-mcp")!.textContent).toContain("github");
  expect(q("status-mcp")!.textContent).toContain("docs");
  expect(q("status-providers")!.textContent).toContain("Acme AI");
  expect(q("status-providers")!.textContent).toContain("1 not connected");
  unmount(app!);
  document.body.innerHTML = "";
  const partial = await render({ "opencode.status": status, "mcp.list": new Error("mcp is down"), "opencode.providers": providers });
  expect(q("status-mcp-error")!.textContent).toContain("mcp is down");
  expect(partial.textContent).toContain("OpenCode 1.19.5 · running");
  expect(q("status-providers")!.textContent).toContain("Acme AI");
});

it("a Claude session shows its Session and MCP sections and asks nothing of OpenCode", async () => {
  sent.length = 0;
  const dialog = await render({ "mcp.list": servers }, ALL_CAPABILITIES);
  expect(q("status-session")!.textContent).toContain("Claude");
  expect(q("status-session")!.textContent).toContain("Opus");
  expect(q("status-session")!.textContent).toContain("/p");
  expect(dialog.textContent).toContain("github");
  expect(q("status-opencode")).toBeNull();
  expect(sent).toEqual([{ type: "mcp.list", cwd: "/p", sessionId: "s", engine: "claude" }]);
});
