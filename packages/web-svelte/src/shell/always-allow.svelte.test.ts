// @module-tag user-visible
// Ported from packages/web/src/always-allow.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, act, createRoot, h as hx, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import ToolCard from "@/transcript/tool-card.svelte";
import InlineWithStep from "./always-allow-test-inline.svelte";
import { AllowDeniedContext, AlwaysAllowDeniedContext, LocalSettingsFileContext } from "@/lib/context.ts";
import type { ToolCall } from "@web/store.ts";

type Always = (id: string, scope: "session" | "local") => Promise<unknown>;
const call = (over: Partial<ToolCall> = {}): ToolCall =>
  ({
    type: "tool_call",
    id: "t1",
    toolUseId: "t1",
    tool: "Bash",
    input: { command: "git push --force origin main" },
    status: "denied",
    denial: { by: "classifier", reason: "[Git Destructive]", rule: "Bash(git push --force origin main)" },
    ...over,
  }) as ToolCall;

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
let lastHas: { always: boolean } | undefined;
afterEach(() => {
  lastHas = undefined;
  return act(() => root.render(null));
});

// A context value is set once per mount (not reactive). The handlers are called through `current`, so a new handler needs no new mount; only
// whether a handler exists changes what the card shows, and that needs a fresh mount.
const current: { always?: Always; allow: (id: string) => Promise<unknown>; file?: () => Promise<string> } = { allow: async () => {} };
const render = async (c: ToolCall, always?: Always, allow: (id: string) => Promise<unknown> = async () => {}, file?: () => Promise<string>) => {
  Object.assign(current, { always, allow, file });
  if (!lastHas || lastHas.always !== !!always) await act(() => root.render(null));
  lastHas = { always: !!always };
  await act(async () =>
    root.render(WithContext, {
      setup: () => AllowDeniedContext.set((id) => current.allow(id)),
      child: hx(WithContext, {
        setup: () => AlwaysAllowDeniedContext.set(always && ((id, scope) => current.always!(id, scope))),
        child: hx(WithContext, { setup: () => LocalSettingsFileContext.set(() => (current.file ?? (() => Promise.reject(new Error("no file"))))()), child: hx(ToolCard, { call: c }) }),
      }),
    }),
  );
};
const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (id: string) => act(async () => void q(id)!.click());

it("shows Always allow next to Allow and retry, only with a handler, on a classifier denial not allowed yet", async () => {
  const h = async () => {};
  await render(call(), h);
  expect(q("always-allow")?.textContent).toBe("Always allow");
  expect(q("allow-and-retry")).not.toBeNull();
  await render(call(), undefined);
  expect(q("always-allow")).toBeNull();
  await render(call({ denial: undefined }), h);
  expect(q("always-allow")).toBeNull();
  await render(call({ denial: { by: "classifier", rule: "Bash(x)", allowed: true } }), h);
  expect(q("always-allow")).toBeNull();
  expect(q("allow-and-retry")?.textContent).toBe("Allowed once");
});

it("a denied step inside an inline task shows the reason but no Allow and retry or Always allow; one inside a normal subagent keeps both (GH-791)", { tags: ["regression"] }, async () => {
  const h = async () => {};
  const inlineCall = { type: "tool_call", id: "i1", toolUseId: "i1", tool: "mcp__claude-ui__inline_task", input: { text: "x" }, status: "running" } as ToolCall;
  const step = call({ id: "s1", toolUseId: "s1", parentId: "i1" });
  root.render(WithContext, { setup: () => AllowDeniedContext.set(h), child: hx(WithContext, { setup: () => AlwaysAllowDeniedContext.set(async () => {}), child: hx(InlineWithStep, { inlineCall, step }) }) }); await settle();
  expect(el.textContent).toContain("[Git Destructive]");
  expect(q("allow-and-retry")).toBeNull();
  expect(q("always-allow")).toBeNull();
  // The same step under a subagent (parentId, no inline run around it).
  await render(call({ parentId: "agent-1" }), h);
  expect(q("allow-and-retry")).not.toBeNull();
  expect(q("always-allow")).not.toBeNull();
});

it("opens an inline panel with the exact rule, and Cancel closes it", async () => {
  await render(call(), async () => {});
  expect(q("always-allow-panel")).toBeNull();
  await click("always-allow");
  expect(q("always-allow")!.getAttribute("aria-expanded")).toBe("true");
  expect(q("always-allow-rule")?.textContent).toBe("Bash(git push --force origin main)");
  expect(q("always-allow-session")?.textContent).toBe("This session");
  expect(q("always-allow-local")?.textContent).toBe("This project");
  await click("always-allow-cancel");
  expect(q("always-allow-panel")).toBeNull();
});

it("a scope button sends the call id and the scope, and disables both while it runs", async () => {
  let done!: () => void;
  const h = vi.fn<Always>(() => new Promise<void>((r) => (done = r)));
  await render(call(), h);
  await click("always-allow");
  await click("always-allow-local");
  expect(h).toHaveBeenCalledWith("t1", "local");
  expect((q("always-allow-session") as HTMLButtonElement).disabled).toBe(true);
  expect((q("always-allow-local") as HTMLButtonElement).disabled).toBe(true);
  await done(); await settle();
  expect(q("always-allow-panel")).toBeNull();
  await click("always-allow");
  await click("always-allow-session");
  expect(h).toHaveBeenLastCalledWith("t1", "session");
});

it("a rejection shows an alert; auto mode ignoring the rule names the rule and the reason", async () => {
  await render(call(), async () => {
    throw Object.assign(new Error("Claude Code drops this kind of rule in auto mode."), { code: "ignored_in_auto" });
  });
  await click("always-allow");
  await click("always-allow-session");
  const alert = el.querySelector('[role="alert"]')!;
  expect(alert.getAttribute("data-testid")).toBe("always-allow-error");
  expect(alert.textContent).toBe("Not saved: auto mode ignores the rule Bash(git push --force origin main). Claude Code drops this kind of rule in auto mode.");
  expect(q("allow-and-retry") && (q("allow-and-retry") as HTMLButtonElement).disabled).toBe(false);
  await render(call(), async () => {
    throw Object.assign(new Error("cannot write x"), { code: "settings_write_failed" });
  });
  await click("always-allow-local");
  expect(q("always-allow-error")?.textContent).toBe("Could not save: cannot write x");
});

it("after Always allow the header shows one disabled label per scope", async () => {
  const h = async () => {};
  await render(call({ denial: { by: "classifier", rule: "Bash(x)", allowed: true, always: "session" } }), h);
  expect(q("always-allowed")?.textContent).toBe("Always allowed (session)");
  expect((q("always-allowed") as HTMLButtonElement).disabled).toBe(true);
  expect(q("always-allow")).toBeNull();
  expect(q("allow-and-retry")).toBeNull();
  await render(call({ denial: { by: "classifier", rule: "Bash(x)", allowed: true, always: "local" } }), h);
  expect(q("always-allowed")?.textContent).toBe("Always allowed (project)");
});

it("a call without a rule says why, with no scope buttons", async () => {
  const h = async () => {};
  await render(call({ tool: "Monitor", input: {}, denial: { by: "classifier" } }), h);
  await click("always-allow");
  expect(q("always-allow-unavailable")?.textContent).toBe("Always allow is not available for Monitor calls: auto mode ignores these rules.");
  expect(q("always-allow-session")).toBeNull();
  await click("always-allow-cancel");
  await render(call({ tool: "Skill", input: {}, denial: { by: "classifier" } }), h);
  await click("always-allow");
  expect(q("always-allow-unavailable")?.textContent).toBe("Always allow is not available for Skill calls: no exact rule fits this call.");
});

it("the project hint names the file the daemon writes, once known", async () => {
  const h = async () => {};
  await render(call(), h, undefined, async () => "/home/me/main-checkout/.claude/settings.local.json");
  await click("always-allow");
  expect(q("always-allow-local-hint")?.textContent).toBe("This project saves to /home/me/main-checkout/.claude/settings.local.json");
  await render(call(), h, undefined, async () => {
    throw new Error("x");
  });
  await click("always-allow-cancel");
  await click("always-allow");
  expect(q("always-allow-local-hint")?.textContent).toBe("This project saves to the local settings file of the repository (.claude/settings.local.json)");
});

it("a failure after the rule was saved says so and names what failed", async () => {
  await render(call(), async () => {
    throw Object.assign(new Error("CLI closed"), { code: "rule_saved" });
  });
  await click("always-allow");
  await click("always-allow-local");
  expect(q("always-allow-error")?.textContent).toBe("The rule Bash(git push --force origin main) was saved, but the call was not retried: CLI closed");
});
