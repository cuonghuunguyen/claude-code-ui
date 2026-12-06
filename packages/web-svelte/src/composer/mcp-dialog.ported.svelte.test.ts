// @module-tag user-visible
// Ported from packages/web/src/mcp-dialog.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, h as hx, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import type { ConfigCapabilities, Engine, McpServerInfo } from "@claude-ui/protocol";
import type { Request } from "@web/client.ts";
import McpDialog from "./mcp-dialog.svelte";

const SERVERS: McpServerInfo[] = [
  { name: "ctx", status: "connected", scope: "user", config: { type: "http", url: "https://x/mcp" }, tools: [{ name: "search", readOnly: true }, { name: "drop", destructive: true }] },
  { name: "broken", status: "failed", scope: "project", error: "Connection closed\nat x", config: { type: "stdio", command: "false" } },
  { name: "auth", status: "needs-auth", scope: "local", config: { type: "http", url: "https://y/mcp" } },
  { name: "off", status: "disabled", scope: "local", config: { type: "stdio", command: "x" } },
  { name: "drive", status: "connected", scope: "claudeai", config: { type: "claudeai-proxy", url: "https://claude.ai/x" } },
];

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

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
  const el = document.createElement("div");
  document.body.append(el);
  const prompt = document.createElement("textarea");
  prompt.setAttribute("aria-label", "Prompt");
  prompt.setAttribute("data-prompt", "");
  // jsdom has no layout: offsetParent is null for every element; the shown prompt box needs one.
  Object.defineProperty(prompt, "offsetParent", { get: () => document.body });
  document.body.append(prompt);
  let setOpen!: (o: boolean) => void;
  function Host() {
    let open = $state(true); const set = (next: any | ((prev: any) => any)) => (open = typeof next === "function" ? (next as (prev: any) => any)(open) : next);
    setOpen = set;
    return hx(McpDialog, { get open() { return open; }, cwd: "/p", sessionId: "s1", server: props.server, engine: props.engine, config: props.config, request: request as never, get onClose() { return () => set(false); } });
  }
  root = createRoot(el);
  root!.render(Host({})); await settle();
  const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const all = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
  const text = () => q("mcp-dialog")?.textContent ?? "";
  const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label);
  const click = (el: HTMLElement | null | undefined) => act(async () => void el!.click());
  const type = async (el: HTMLElement, v: string) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  return { q, all, text, button, click, type, calls, request, prompt, setServers: (s: McpServerInfo[]) => (servers = s), setOpen };
}

// The first dialog render loads Base UI cold.

it("shows loading, empty and load error states with Retry", async () => {
  let fail = true;
  const d = await render({ "mcp.list": () => (fail ? Promise.reject(new Error("boom")) : { servers: [] }) });
  expect(d.text()).toContain("Failed to load servers: boom");
  expect(d.text()).toContain("Retry");
  fail = false;
  await d.click(d.button("Retry"));
  expect(d.text()).toContain("No MCP servers configured.");
  expect(d.button("Add server")).toBeTruthy();
});

const OPENCODE: ConfigCapabilities = { mcpScopes: ["project"], mcpTransports: ["stdio", "http"], skillStates: ["on", "off"], gaps: { mcpTools: "OpenCode does not list the tools of a server.", mcpRemoveScope: "Remove it from ~/.config/opencode/opencode.json." } };

it("with the mcpAuth gap (OpenCode 2) a server that needs sign-in shows the reason and no Authenticate, and a connected remote server no Clear authentication", { timeout: 20_000 }, async () => {
  const gap = "OpenCode 2 signs MCP servers in through its integrations. Sign in with OpenCode's own app.";
  const caps: ConfigCapabilities = { ...OPENCODE, gaps: { ...OPENCODE.gaps, mcpAuth: gap } };
  const servers: McpServerInfo[] = [
    { name: "needy", status: "needs-auth", scope: "project", config: { type: "http", url: "https://x/mcp" } },
    { name: "linked", status: "connected", scope: "project", config: { type: "http", url: "https://y/mcp" } },
  ];
  const d = await render({}, { engine: "opencode", config: caps, servers });
  await d.click(d.all("mcp-row").find((r) => r.textContent?.startsWith("needy")));
  expect(d.q("mcp-authenticate")).toBeNull();
  expect(d.q("mcp-auth-gap")?.textContent).toBe(gap);
  await d.click(d.button("← Back to list"));
  await d.click(d.all("mcp-row").find((r) => r.textContent?.startsWith("linked")));
  expect(d.q("mcp-clearAuth")).toBeNull();
  expect(d.q("mcp-reconnect")).not.toBeNull();
});
