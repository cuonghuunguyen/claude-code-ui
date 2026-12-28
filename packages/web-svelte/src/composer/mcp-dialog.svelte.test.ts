// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { ConfigCapabilities, Engine, McpServerInfo } from "@claude-ui/protocol";
import type { Request } from "@web/client.ts";
import McpDialog from "./mcp-dialog.svelte";
import { addPrompt, all, click, closed, q, settle, type as typeIn } from "./dialog-test-utils.ts";

const SERVERS: McpServerInfo[] = [
  { name: "ctx", status: "connected", scope: "user", config: { type: "http", url: "https://x/mcp" }, tools: [{ name: "search", readOnly: true }, { name: "drop", destructive: true }] },
  { name: "broken", status: "failed", scope: "project", error: "Connection closed\nat x", config: { type: "stdio", command: "false" } },
  { name: "auth", status: "needs-auth", scope: "local", config: { type: "http", url: "https://y/mcp" } },
  { name: "off", status: "disabled", scope: "local", config: { type: "stdio", command: "x" } },
  { name: "drive", status: "connected", scope: "claudeai", config: { type: "claudeai-proxy", url: "https://claude.ai/x" } },
];

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const nows = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "");
const trim = (s: string | null | undefined) => (s ?? "").trim();

type Handler = (msg: Request) => unknown;
async function render(handlers: Record<string, Handler> = {}, props: { server?: string; engine?: Engine; config?: ConfigCapabilities; servers?: McpServerInfo[] } = {}) {
  let servers = structuredClone(props.servers ?? SERVERS);
  const calls: Request[] = [];
  const request = vi.fn(async (msg: Request) => {
    calls.push(msg);
    const h = handlers[msg.type];
    if (h) return h(msg);
    if (msg.type === "mcp.list") return { servers };
    return {};
  });
  const prompt = addPrompt();
  const state = $state({ open: true });
  app = mount(McpDialog, {
    target: document.body,
    props: {
      cwd: "/p",
      sessionId: "s1",
      server: props.server,
      engine: props.engine,
      config: props.config,
      request: request as never,
      get open() {
        return state.open;
      },
      onClose: () => (state.open = false),
    },
  });
  await settle();
  const text = () => q("mcp-dialog")?.textContent ?? "";
  const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => trim(b.textContent) === label);
  const row = (name: string) => all("mcp-row").find((r) => trim(r.textContent).startsWith(name));
  return { text, button, row, calls, request, prompt, setServers: (s: McpServerInfo[]) => (servers = s), state };
}

it("lists servers by scope with status icons and labels, disabled rows dimmed; filter and no match", async () => {
  const d = await render();
  expect(d.calls[0]).toEqual({ type: "mcp.list", cwd: "/p", sessionId: "s1" });
  expect(all("mcp-scope").map((e) => nows(e.textContent))).toEqual(["Project(1)", "Local(2)", "User(1)", "claude.ai(1)"]);
  expect(all("mcp-row").map((r) => nows(r.textContent))).toEqual(["broken✗Failed", "auth⚠NeedsAuth", "off○Disabled", "ctx✓Connected", "drive✓Connected"]);
  expect(all("mcp-row")[0]!.getAttribute("role")).toBe("button");
  await typeIn(q("mcp-filter")!, "zzz");
  expect(d.text()).toContain("No matching servers.");
  await typeIn(q("mcp-filter")!, "c");
  expect(all("mcp-row").map((r) => trim(r.querySelector("span")!.textContent))).toEqual(["ctx"]);
});

it("shows load error with Retry, then the empty state", async () => {
  let fail = true;
  const d = await render({ "mcp.list": () => (fail ? Promise.reject(new Error("boom")) : { servers: [] }) });
  expect(d.text()).toContain("Failed to load servers: boom");
  expect(d.text()).toContain("Retry");
  fail = false;
  await click(d.button("Retry"));
  expect(d.text()).toContain("No MCP servers configured.");
  expect(d.button("Add server")).toBeTruthy();
});

it("opens a server with Enter: back link, error first line, actions per status with busy labels and banners", async () => {
  let release!: () => void;
  const d = await render({ "mcp.reconnect": () => new Promise<void>((r) => (release = r)) });
  all("mcp-row")[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await settle();
  expect(d.text()).toContain("← Back to list");
  expect(d.text()).toContain("Connection closed");
  expect(d.text()).not.toContain("at x");
  expect(d.button("Authenticate")).toBeUndefined();
  expect(["Reconnect", "Disable", "Remove"].every((l) => d.button(l))).toBe(true);
  await click(d.button("Reconnect"));
  expect(d.button("Reconnecting…")).toBeTruthy();
  release();
  await settle();
  expect(d.calls.find((c) => c.type === "mcp.reconnect")).toEqual({ type: "mcp.reconnect", cwd: "/p", sessionId: "s1", name: "broken" });
  expect(trim(q("banner-success")!.textContent)).toBe("Reconnected to broken");
  await click(d.button("← Back to list"));
  expect(all("mcp-row")).toHaveLength(5);
});

it("connected HTTP server: Clear authentication, Disable with its banner, tools with annotation badges", async () => {
  const d = await render({ "mcp.clearAuth": () => Promise.reject(new Error("")) }, { server: "ctx" });
  expect(["Reconnect", "Clear authentication", "Disable"].every((l) => d.button(l))).toBe(true);
  await click(q("mcp-tools-toggle"));
  expect(nows(all("mcp-tools")[0]!.textContent)).toBe("searchread-onlydropdestructive");
  expect(trim(q("mcp-tools-toggle")!.textContent)).toBe("Hide tools ▴");
  await click(d.button("Clear authentication"));
  expect(trim(q("banner-error")!.textContent)).toBe("Failed to clear authentication");
  await click(d.button("Disable"));
  expect(d.calls.find((c) => c.type === "mcp.toggle")).toMatchObject({ name: "ctx", enabled: false });
  // Back on the list with the result.
  expect(trim(q("banner-success")!.textContent)).toBe("Disabled ctx");
  expect(q("mcp-detail")).toBeNull();
});

it("disabled server: only Enable; claude.ai server: no Remove", async () => {
  const d = await render({}, { server: "off" });
  expect(d.button("Enable")).toBeTruthy();
  expect(d.button("Disable")).toBeUndefined();
  await click(d.button("Enable"));
  expect(trim(q("banner-success")!.textContent)).toBe("Enabled off");
  await click(d.button("← Back to list"));
  await click(d.row("drive"));
  expect(d.button("Remove")).toBeUndefined();
  expect(d.button("Clear authentication")).toBeUndefined();
});

it("a failed Reconnect shows its failure text; a failed Enable goes back with the reason", async () => {
  const fail = () => Promise.reject(new Error("Connection closed"));
  const d = await render({ "mcp.reconnect": fail, "mcp.toggle": fail }, { server: "broken" });
  await click(d.button("Reconnect"));
  expect(trim(q("banner-error")!.textContent)).toBe("Failed to reconnect: Connection closed");
  expect(q("banner-success")).toBeNull();
  await click(d.button("← Back to list"));
  await click(d.row("off"));
  await click(d.button("Enable"));
  expect(trim(q("banner-error")!.textContent)).toBe("off was not changed: Connection closed");
  expect(nows(q("mcp-detail")!.textContent)).toContain("○Disabled");
  expect(d.button("Enable")).toBeTruthy();
});

it("Disable changes the row at the click; the success banner waits for the save", async () => {
  let release!: () => void;
  const d = await render({ "mcp.toggle": () => new Promise<void>((r) => (release = r)) }, { server: "ctx" });
  await click(d.button("Disable"));
  expect(q("mcp-detail")).toBeNull();
  expect(nows(d.row("ctx")!.textContent)).toBe("ctx○Disabled");
  expect(q("banner-success")).toBeNull();
  d.setServers(SERVERS.map((s) => (s.name === "ctx" ? { ...s, status: "disabled" } : s)));
  release();
  await settle();
  expect(trim(q("banner-success")!.textContent)).toBe("Disabled ctx");
  expect(nows(d.row("ctx")!.textContent)).toBe("ctx○Disabled");
});

it("Enable shows Connecting and Disable at once; a server that then fails to connect stays switched on", async () => {
  let release!: (v: unknown) => void;
  const d = await render({ "mcp.toggle": () => new Promise((r) => (release = r)) }, { server: "off" });
  d.button("Enable")!.focus();
  await click(d.button("Enable"));
  expect(nows(q("mcp-detail")!.textContent)).toContain("◐Connecting…");
  expect(d.button("Disable")!.disabled).toBe(false);
  expect(document.activeElement).toBe(d.button("Disable"));
  const servers = SERVERS.map((s): McpServerInfo => (s.name === "off" ? { ...s, status: "failed", error: "Connection closed" } : s));
  d.setServers(servers);
  release({ servers });
  await settle();
  expect(nows(q("mcp-detail")!.textContent)).toContain("✗Failed");
  expect(d.button("Disable")).toBeTruthy();
  expect(q("switch-note")).toBeNull();
});

it("Enable keeps its banner when the refreshed list shows the server connected", async () => {
  let servers = structuredClone(SERVERS);
  const d = await render({ "mcp.toggle": () => void (servers = servers.map((s) => (s.name === "off" ? { ...s, status: "connected" } : s))), "mcp.list": () => ({ servers }) }, { server: "off" });
  await click(d.button("Enable"));
  expect(trim(q("banner-success")!.textContent)).toBe("Enabled off");
  expect(d.button("Disable")).toBeTruthy();
});

it("Disable from a filtered list returns to the whole list", async () => {
  const d = await render();
  await typeIn(q("mcp-filter")!, "ctx");
  expect(all("mcp-row")).toHaveLength(1);
  await click(all("mcp-row")[0]);
  await click(d.button("Disable"));
  expect(trim(q("banner-success")!.textContent)).toBe("Disabled ctx");
  expect(all("mcp-row")).toHaveLength(5);
  expect((q("mcp-filter") as HTMLInputElement).value).toBe("");
});

it("Remove asks inline, then removes from its scope and returns to the list", async () => {
  const d = await render({}, { server: "auth" });
  await click(d.button("Remove"));
  expect(q("mcp-remove-confirm")!.textContent).toContain("Remove auth from local config?");
  // The safe choice has the focus: Enter or Space does not remove by accident.
  expect(document.activeElement).toBe(d.button("Cancel"));
  await click(d.button("Cancel"));
  expect(q("mcp-remove-confirm")).toBeNull();
  await click(d.button("Remove"));
  d.setServers(SERVERS.filter((s) => s.name !== "auth"));
  await click(d.button("Confirm remove"));
  expect(d.calls.find((c) => c.type === "mcp.remove")).toEqual({ type: "mcp.remove", cwd: "/p", name: "auth", scope: "local" });
  expect(trim(q("banner-success")!.textContent)).toBe("auth removed from the local config. Sessions already running still use it until they restart.");
  expect(all("mcp-row")).toHaveLength(4);
});

it("Authenticate opens the sign-in page, waits with Check connection and the paste field, polls every 2 s until connected", async () => {
  const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
  const open = vi.spyOn(window, "open").mockReturnValue(tab as never);
  let callbackOk = false;
  const d = await render(
    {
      "mcp.authenticate": () => ({ authUrl: "https://auth/x", requiresUserAction: true }),
      "mcp.oauthCallback": () => (callbackOk ? {} : Promise.reject(new Error("Invalid callback URL — no authorization code, or it belongs to a different sign-in attempt (state mismatch). The flow is still open; retry"))),
    },
    { server: "auth" },
  );
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  await click(d.button("Authenticate"));
  expect(open).toHaveBeenCalledWith("about:blank", "_blank");
  expect(tab.opener).toBeNull();
  expect(tab.location.href).toBe("https://auth/x");
  const wait = q("mcp-auth-wait")!;
  expect(wait.textContent).toContain("Waiting for sign-in in the browser…");
  expect(wait.textContent).toContain("Browser shows a connection error after sign-in? Copy that page's address and paste it here:");
  expect((q("mcp-callback") as HTMLInputElement).placeholder).toBe("http://localhost:.../callback?code=...&state=...");
  expect(wait.querySelector("a")!.getAttribute("href")).toBe("https://auth/x");
  expect(wait.querySelector("a")!.className).toContain("max-md:min-h-11");
  expect([...document.querySelectorAll("a")].find((x) => trim(x.textContent) === "Learn more about MCP")!.className).toContain("max-md:min-h-11");
  expect(d.button("Check connection")).toBeTruthy();
  expect(d.button("Authenticate")).toBeUndefined();
  await typeIn(q("mcp-callback")!, "http://localhost:1/callback");
  await click(d.button("Submit"));
  expect(q("banner-error")!.textContent).toContain("Invalid callback URL");
  const lists = () => d.calls.filter((c) => c.type === "mcp.list").length;
  const before = lists();
  vi.advanceTimersByTime(2000);
  await settle();
  expect(lists()).toBe(before + 1);
  d.setServers(SERVERS.map((s) => (s.name === "auth" ? { ...s, status: "connected" } : s)));
  vi.advanceTimersByTime(2000);
  await settle();
  expect(q("mcp-auth-wait")).toBeNull();
  const after = lists();
  vi.advanceTimersByTime(6000);
  await settle();
  expect(lists()).toBe(after);
  open.mockRestore();
});

async function signInByPage(result: () => unknown) {
  vi.spyOn(window, "open").mockReturnValue({ opener: {}, location: { href: "" }, close: vi.fn() } as never);
  const d = await render(
    {
      "mcp.authenticate": (m) => ({ authUrl: "https://auth/x", requiresUserAction: true, ...(!(m as { manual?: boolean }).manual && { callback: "f1" }) }),
      "mcp.authResult": result,
    },
    { server: "auth" },
  );
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  await click(d.button("Authenticate"));
  const poll = async () => {
    vi.advanceTimersByTime(2000);
    await settle();
  };
  return { ...d, poll };
}

it("a sign-in that returns to claude-ui shows no paste field and ends with Connected", async () => {
  let state = "waiting";
  const d = await signInByPage(() => ({ state }));
  expect(q("mcp-auth-wait")!.textContent).toContain("Finish signing in in the browser tab. This window updates by itself.");
  expect(q("mcp-callback")).toBeNull();
  await d.poll();
  expect(d.calls.filter((c) => c.type === "mcp.authResult")).toEqual([{ type: "mcp.authResult", id: "f1" }]);
  // A reconnect would replace the Engine's waiting sign-in.
  await click(d.button("Check connection"));
  expect(d.calls.filter((c) => c.type === "mcp.reconnect")).toEqual([]);
  expect(q("mcp-auth-wait")).not.toBeNull();
  state = "done";
  d.setServers(SERVERS.map((s) => (s.name === "auth" ? { ...s, status: "connected" as const } : s)));
  await d.poll();
  expect(q("mcp-auth-wait")).toBeNull();
  expect(q("banner-success")).not.toBeNull();
});

it("a refused sign-in ends the waiting and says so", async () => {
  const d = await signInByPage(() => ({ state: "denied" }));
  await d.poll();
  expect(q("mcp-auth-wait")).toBeNull();
  expect(q("banner-error")!.textContent).toContain("The sign-in was cancelled or refused.");
  expect(d.button("Authenticate")).toBeTruthy();
});

it("Paste the address instead starts the sign-in again with the paste field", async () => {
  const d = await signInByPage(() => ({ state: "waiting" }));
  await click(q("mcp-paste-instead") as HTMLElement);
  expect(d.calls.filter((c) => c.type === "mcp.authenticate").at(-1)).toMatchObject({ manual: true });
  expect(q("mcp-callback")).not.toBeNull();
  expect(q("mcp-paste-instead")).toBeNull();
  expect(document.activeElement).toBe(q("mcp-callback"));
});

it("Authenticate does not open a sign-in URL that is not https (or http on this machine)", async () => {
  const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
  const open = vi.spyOn(window, "open").mockReturnValue(tab as never);
  const d = await render({ "mcp.authenticate": () => ({ authUrl: "javascript:alert(1)", requiresUserAction: true }) }, { server: "auth" });
  await click(d.button("Authenticate"));
  expect(tab.location.href).toBe("");
  expect(tab.close).toHaveBeenCalled();
  expect(q("banner-error")!.textContent).toContain("not https");
  expect(q("mcp-auth-wait")).toBeNull();
  open.mockRestore();
});

it("polls every 5 s while a server is connecting", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const d = await render({ "mcp.list": () => ({ servers: [{ name: "p", status: "pending", scope: "user", config: { type: "stdio" } }] }) });
  const n = d.calls.length;
  vi.advanceTimersByTime(5000);
  await settle();
  expect(d.calls.length).toBe(n + 1);
  expect(nows(d.text())).toContain("◐Connecting…");
});

it("add form: validation texts, transports, project scope warning, submit and its banner", async () => {
  const d = await render({ "mcp.add": (m) => ((m as { name: string }).name === "dup" ? Promise.reject(new Error("MCP server dup already exists in local config")) : {}) });
  const id = (x: string) => document.getElementById(x)!;
  const inView = vi.fn(function (this: HTMLElement) { return trim(this.textContent); });
  HTMLElement.prototype.scrollIntoView = inView as never;
  await click(q("mcp-add"));
  expect(d.text()).toContain("Add MCP server");
  await click(d.button("Add server"));
  await click(d.button("Add server"));
  // The button can be far below the error: each try brings it into view.
  expect(inView.mock.results.map((r) => r.value)).toEqual(["Enter a server name.", "Enter a server name."]);
  expect(trim(q("banner-error")!.textContent)).toBe("Enter a server name.");
  await typeIn(id("mcp-add-name"), "my tools");
  await click(d.button("Add server"));
  expect(trim(q("banner-error")!.textContent)).toBe("my tools is not a valid name: use only letters, digits, - and _.");
  await typeIn(id("mcp-add-name"), "tools");
  await typeIn(id("mcp-add-command"), "npx");
  await typeIn(id("mcp-add-env"), "A=1\nbad");
  await click(d.button("Add server"));
  expect(trim(q("banner-error")!.textContent)).toBe("Line 2: write environment variables as KEY=value.");
  await click([...document.querySelectorAll("button")].find((b) => trim(b.textContent).startsWith("HTTP (remote)")));
  expect(document.getElementById("mcp-add-command")).toBeNull();
  await typeIn(id("mcp-add-url"), "https://x/mcp");
  await typeIn(id("mcp-add-headers"), "nocolon");
  await click(d.button("Add server"));
  expect(trim(q("banner-error")!.textContent)).toBe("Line 1: write headers as Name: value.");
  await typeIn(id("mcp-add-headers"), "Authorization: Bearer t");
  await click([...document.querySelectorAll("button")].find((b) => trim(b.textContent).startsWith("Project")));
  expect(d.text()).toContain("Written to .mcp.json, so everyone who opens this project gets this server.");
  await click(d.button("Add server"));
  expect(d.calls.find((c) => c.type === "mcp.add")).toEqual({ type: "mcp.add", cwd: "/p", name: "tools", scope: "project", config: { transport: "http", url: "https://x/mcp", headers: ["Authorization: Bearer t"] } });
  expect(trim(q("banner-success")!.textContent)).toBe("tools saved to the project config. New sessions will load it.");
  expect(q("mcp-add-form")).toBeNull();
  await click(q("mcp-add"));
  await typeIn(id("mcp-add-name"), "dup");
  await typeIn(id("mcp-add-command"), "x");
  await click(d.button("Add server"));
  expect(trim(q("banner-error")!.textContent)).toBe("MCP server dup already exists in local config");
  expect(inView.mock.results.at(-1)!.value).toBe("MCP server dup already exists in local config");
  delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
});

it("Esc closes the dialog and returns the focus to the prompt box", async () => {
  const d = await render();
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await closed();
  expect(q("mcp-dialog")).toBeNull();
  expect(document.activeElement).toBe(d.prompt);
});

const OPENCODE: ConfigCapabilities = { mcpScopes: ["project"], mcpTransports: ["stdio", "http"], skillStates: ["on", "off"], gaps: { mcpTools: "OpenCode does not list the tools of a server.", mcpRemoveScope: "Remove it from ~/.config/opencode/opencode.json." } };

it("with OpenCode flags the add form offers only Project scope, a user server shows the reason instead of Remove, tools show the reason", async () => {
  const servers: McpServerInfo[] = [
    { name: "mine", status: "connected", scope: "project", config: { type: "stdio", command: "node" } },
    { name: "global", status: "connected", scope: "user", config: { type: "http", url: "https://x/mcp" } },
  ];
  const d = await render({}, { engine: "opencode", config: OPENCODE, servers });
  expect(d.calls[0]).toEqual({ type: "mcp.list", cwd: "/p", sessionId: "s1", engine: "opencode" });
  await click(d.row("global"));
  expect(q("mcp-remove")).toBeNull();
  expect(trim(q("mcp-remove-gap")?.textContent)).toBe(OPENCODE.gaps.mcpRemoveScope);
  expect(trim(q("mcp-tools-gap")?.textContent)).toBe(OPENCODE.gaps.mcpTools);
  await click(d.button("← Back to list"));
  await click(d.row("mine"));
  expect(q("mcp-remove")).not.toBeNull();
  await click(d.button("← Back to list"));
  await click(q("mcp-add"));
  const group = (name: string) => [...document.querySelectorAll<HTMLElement>(`[role="group"][aria-label="${name}"] button`)].map((b) => trim(b.textContent));
  expect(group("Scope")).toHaveLength(1);
  expect(group("Scope")[0]).toMatch(/^Project/);
  expect(group("Transport").some((t) => t.startsWith("SSE"))).toBe(false);
  expect(group("Transport")).toHaveLength(2);
});

it("with OpenCode flags that write the user scope, a user server has Remove with no reason and the add form offers Project (selected) then User with its file", async () => {
  const caps: ConfigCapabilities = { mcpScopes: ["project", "user"], mcpTransports: ["stdio", "http"], skillStates: ["on", "off"], gaps: { mcpTools: OPENCODE.gaps.mcpTools } };
  const servers: McpServerInfo[] = [{ name: "global", status: "connected", scope: "user", config: { type: "http", url: "https://x/mcp" } }];
  const d = await render({}, { engine: "opencode", config: caps, servers });
  await click(d.row("global"));
  expect(q("mcp-remove")).not.toBeNull();
  expect(q("mcp-remove-gap")).toBeNull();
  await click(d.button("Remove"));
  expect(q("mcp-remove-confirm")!.textContent).toContain("Remove global from user config?");
  await click(d.button("Cancel"));
  await click(d.button("← Back to list"));
  await click(q("mcp-add"));
  const scope = [...document.querySelectorAll<HTMLElement>('[role="group"][aria-label="Scope"] button')];
  expect(scope.map((b) => nows(b.textContent))).toEqual([nows("ProjectEveryone on this project, via opencode.json"), nows("UserYou, in every project, via ~/.config/opencode/opencode.json")]);
  expect(scope.map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
  await typeIn(document.getElementById("mcp-add-name")!, "gnew");
  await click(scope[1]!);
  await typeIn(document.getElementById("mcp-add-command")!, "node");
  await click(d.button("Add server"));
  expect(d.calls.find((c) => c.type === "mcp.add")).toMatchObject({ type: "mcp.add", name: "gnew", scope: "user" });
});

it("with the mcpAuth gap a server that needs sign-in shows the reason and no Authenticate, and a connected remote server no Clear authentication", async () => {
  const gap = "OpenCode 2 signs MCP servers in through its integrations. Sign in with OpenCode's own app.";
  const caps: ConfigCapabilities = { ...OPENCODE, gaps: { ...OPENCODE.gaps, mcpAuth: gap } };
  const servers: McpServerInfo[] = [
    { name: "needy", status: "needs-auth", scope: "project", config: { type: "http", url: "https://x/mcp" } },
    { name: "linked", status: "connected", scope: "project", config: { type: "http", url: "https://y/mcp" } },
  ];
  const d = await render({}, { engine: "opencode", config: caps, servers });
  await click(d.row("needy"));
  expect(q("mcp-authenticate")).toBeNull();
  expect(trim(q("mcp-auth-gap")?.textContent)).toBe(gap);
  await click(d.button("← Back to list"));
  await click(d.row("linked"));
  expect(q("mcp-clearAuth")).toBeNull();
  expect(q("mcp-reconnect")).not.toBeNull();
});

it("an Engine with own texts: neutral words, no paste field for a sign-in, no switch and no Remove for a server of the project", async () => {
  const caps: ConfigCapabilities = { mcpScopes: ["user"], mcpTransports: ["stdio", "http"], skillStates: ["on", "off"], texts: {}, gaps: { mcpClearAuth: "no clear", mcpReadOnly: "Codex lets claude-ui change only your user configuration." } };
  const servers: McpServerInfo[] = [
    { name: "ours", status: "unchecked", scope: "project", config: { type: "stdio", command: "node" } },
    { name: "web", status: "needs-auth", scope: "user", config: { type: "http", url: "https://x/mcp" } },
  ];
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const d = await render({ "mcp.authenticate": () => ({ requiresUserAction: true, authUrl: "https://auth.example.com/a" }) }, { engine: "codex", config: caps, servers });
  let seen = d.text();
  await click(d.row("ours"));
  expect(d.text()).toContain("Not checked");
  for (const b of ["mcp-disable", "mcp-remove"]) expect(q(b)).toBeNull();
  expect(trim(q("mcp-remove-gap")?.textContent)).toBe(caps.gaps.mcpReadOnly);
  seen += d.text();
  await click(d.button("← Back to list"));
  await click(d.row("web"));
  await click(q("mcp-authenticate"));
  expect(q("mcp-auth-wait")).not.toBeNull();
  expect(q("mcp-callback")).toBeNull();
  expect(document.querySelector('a[href="https://auth.example.com/a"]')).not.toBeNull();
  seen += d.text();
  await click(d.button("← Back to list"));
  await click(q("mcp-add"));
  expect([...document.querySelectorAll<HTMLElement>('[role="group"][aria-label="Scope"] button')].map((b) => nows(b.textContent))).toEqual([nows("UserYou, in every project")]);
  seen += d.text();
  expect(seen).not.toMatch(/opencode|claude(?!-ui)/i);
  expect(document.querySelector('a[href*="claude.com"]')).toBeNull();
  open.mockRestore();
});

it("a failed save whose change had arrived: the note goes once a list shows it", async () => {
  let servers = structuredClone(SERVERS);
  const d = await render({
    "mcp.list": () => ({ servers }),
    "mcp.toggle": () => {
      servers = servers.map((s): McpServerInfo => (s.name === "off" ? { ...s, status: "connected" } : s));
      throw new Error("Connection lost");
    },
  }, { server: "off" });
  await click(d.button("Enable"));
  expect(d.button("Disable")).toBeTruthy();
  expect(q("banner-error")).toBeNull();
});

// The app builds one props object for the lazy dialog: a `config.changed` replaces every prop at once, with the same values.
it("a config change keeps the open dialog: no reload from scratch, the note and the focus stay", async () => {
  let bag = $state.raw({ changed: 0 });
  const request = vi.fn(async (msg: Request) => {
    if (msg.type === "mcp.list") return { servers: structuredClone(SERVERS) };
    if (msg.type === "mcp.toggle") throw new Error("boom");
    return {};
  });
  app = mount(McpDialog, {
    target: document.body,
    props: {  request: request as never, onClose: vi.fn(), get open() { return !!bag; }, get cwd() { return bag && "/p"; }, get sessionId() { return bag && "s1"; }, get changed() { return bag.changed; } },
  });
  await settle();
  await click(all("mcp-row").find((r) => r.textContent!.startsWith("off")));
  await click([...document.querySelectorAll("button")].find((b) => b.textContent!.trim() === "Enable"));
  expect(q("mcp-detail")!.textContent).toContain("off was not changed: boom");
  const focused = document.activeElement;
  bag = { changed: 1 };
  flushSync();
  expect(q("mcp-detail")).not.toBeNull();
  await settle();
  expect(q("mcp-detail")!.textContent).toContain("off was not changed: boom");
  expect(document.activeElement).toBe(focused);
});
