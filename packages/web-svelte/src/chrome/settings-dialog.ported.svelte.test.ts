// @module-tag user-visible
// Ported from packages/web/src/settings-dialog.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, act, collapse, constant, createRoot, h as hx, settle, squash } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import type { AddonInfo, DockerState, Settings, SideInfo } from "@claude-ui/protocol";
import { AddonsContext } from "@/lib/context.ts";
import { applyAddonThemes } from "@web/theme.ts";
import { addonThemes } from "@web/themes.ts";
import type { Request } from "@web/client.ts";
import { openSelect, pickItem } from "./settings-test-utils.svelte";
import SettingsDialog from "./settings-dialog.svelte";
import { saveGroup } from "./settings-dialog.svelte";
import { loadSignalOnly, saveSignalOnly } from "@web/signal.ts";
import { loadKeepAwake, saveKeepAwake } from "@web/keep-awake.ts";
import { bind, resetAll } from "@web/keymap.ts";
import type { TabGrouping } from "@web/tab-grouping.ts";
import { loadSidebarView, saveSidebarView } from "@web/sessions.ts";
import { WEB_VERSION } from "@web/version.ts";

let root: ReturnType<typeof createRoot> | undefined;
/** Addons the Settings dialog sees (AddonsContext); reset after each test. */
let testAddons: AddonInfo[] = [];
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  testAddons = [];
});

async function render({ project, overrides, legacy = false, sides, docker, failGet = false, tokenReset = false, group, daemon = { host: "box" } as { host: string; version?: string; desktopForcedOff?: true; keepAwake?: { supported: boolean; error?: string }; shortcut?: { installed: boolean } } | null, push = { on: false, supported: true, busy: false, error: undefined as string | undefined } }: { project?: { cwd: string; name: string; side?: string }; overrides?: Settings["projects"]["overrides"]; legacy?: boolean; sides?: SideInfo[]; docker?: DockerState; failGet?: boolean; tokenReset?: boolean; group?: string; daemon?: { host: string; version?: string; desktopForcedOff?: true; keepAwake?: { supported: boolean; error?: string }; shortcut?: { installed: boolean } } | null; push?: { on: boolean; supported: boolean; busy: boolean; error: string | undefined } } = {}) {
  const toggle = vi.fn();
  localStorage.removeItem("claude-ui.settingsGroup");
  if (group) localStorage.setItem("claude-ui.settingsGroup", group);
  const onTabGrouping = vi.fn();
  const onRestartGuide = vi.fn();
  const onTabCompact = vi.fn();
  const onTabAutoClose = vi.fn();
  const onShortcuts = vi.fn();
  const onAddons = vi.fn();
  const onProjectSettings = vi.fn();
  let settings: Settings = { orchestration: { enabled: false, workerCap: 4, workerMode: "coordinator", workerNotifications: true, closeFinished: true }, sessions: { defaultMode: "auto", engine: "claude", coldCacheCompact: "ask" }, opencode: { path: "", autoModel: "", autoAllow: [], autoBlock: [], autoEnvironment: [], autoReplaceDefaults: false, autoSkipPermissions: [], autoOnlyPermissions: [], autoUnsure: "ask", autoModeLog: true, autoModeLogMaxMB: 20 }, usageLimit: { autoContinue: true }, focus: { nextForYou: false }, notifications: { desktop: true }, power: { keepAwake: false }, performance: { monitor: true }, chrome: { enabled: false }, chat: { visualize: true }, terminalAccess: { enabled: true }, inlineTask: { enabled: true, model: "haiku", openCodeModel: "" }, fork: { enabled: true }, claude: { account: "" }, history: { enabled: true, exclude: ["**/node_modules/**", "**/.git/**"] }, jira: { url: "", email: "", template: "{type}/{key}-{summary}", jql: "" }, git: { autoRepositoryDetection: true, repositoryScanIgnoredFolders: ["node_modules"], scanRepositories: [], ignoredRepositories: [], detectSubmodules: true, ignoreSubmodules: false, commitMessageInstruction: "", commitMessageInstructions: {}, commitMessageWarm: false, commitMessageEngine: "claude", commitMessageModel: "haiku", commitMessageOpenCodeModel: "" }, launcher: { port: 4280, roots: [], tailscale: false, lan: false, allowBypass: false, updateCheck: true, osNotify: true, open: true, command: "" }, labels: { projects: {}, sides: {} }, projects: { overrides: overrides ?? {} }, editor: { command: "", name: "" }, back: { marks: {} }, discussion: { byOwner: {} }, app: { icon: "", name: "" } };
  if (legacy) (delete (settings as Partial<Settings>).power, delete (settings as Partial<Settings>).app, delete (settings as Partial<Settings>).launcher);
  let refuse: string | undefined;
  let refuseCode: string | undefined;
  const calls: Request[] = [];
  let jiraToken = false;
  let jiraTokenReset = tokenReset;
  let claudeAccounts: { id: string; name: string }[] = [];
  const request = vi.fn(async (msg: Request) => {
    calls.push(msg);
    if (failGet && msg.type === "settings.get") throw new Error("daemon unreachable");
    if (msg.type === "settings.set") {
      if (refuse) throw Object.assign(new Error(refuse), { code: refuseCode });
      const v = (msg.patch.orchestration ?? {}) as Record<string, unknown>;
      if (typeof v.workerCap === "number" && (v.workerCap < 1 || v.workerCap > 20 || !Number.isInteger(v.workerCap))) throw new Error("Maximum workers per tree must be a whole number from 1 to 20");
      settings = { orchestration: { ...settings.orchestration, ...v }, sessions: { ...settings.sessions, ...((msg.patch.sessions ?? {}) as object) }, usageLimit: { ...settings.usageLimit, ...((msg.patch.usageLimit ?? {}) as object) }, chat: { ...settings.chat, ...((msg.patch.chat ?? {}) as object) }, terminalAccess: { ...settings.terminalAccess, ...((msg.patch.terminalAccess ?? {}) as object) }, inlineTask: { ...settings.inlineTask, ...((msg.patch.inlineTask ?? {}) as object) }, fork: { ...settings.fork, ...((msg.patch.fork ?? {}) as object) }, focus: { ...settings.focus, ...((msg.patch.focus ?? {}) as object) }, notifications: { ...settings.notifications, ...((msg.patch.notifications ?? {}) as object) }, power: { ...settings.power, ...((msg.patch.power ?? {}) as object) }, performance: { ...settings.performance, ...((msg.patch.performance ?? {}) as object) }, chrome: { ...settings.chrome, ...((msg.patch.chrome ?? {}) as object) }, jira: { ...settings.jira, ...((msg.patch.jira ?? {}) as object) }, opencode: { ...settings.opencode, ...((msg.patch.opencode ?? {}) as object) }, git: { ...settings.git, ...((msg.patch.git ?? {}) as object) }, ...(settings.launcher && { launcher: { ...settings.launcher, ...((msg.patch.launcher ?? {}) as object) } }), labels: { ...settings.labels, ...((msg.patch.labels ?? {}) as object) }, ...(settings.app && { app: { ...settings.app, ...((msg.patch.app ?? {}) as object) } }) } as Settings;
    }
    if (msg.type === "opencode.status") return { state: "running", version: "1.18.34" };
    if (msg.type === "launcher.shortcut") return { installed: msg.on };
    if (msg.type === "perf.report") return { daemon: { pid: 1, since: 0, monitor: settings.performance.monitor, eld: { resolutionMs: 50 }, elu: 0, handlers: {}, spans: {}, children: {}, memory: [], worst: [], cost: { ownMs: 0, wallMs: 0 } } };
    if (msg.type === "jira.token") (jiraToken = msg.token !== null), (jiraTokenReset = false);
    if (msg.type === "jira.test") return { user: "Ann Example" };
    if (msg.type === "claude.account.add") claudeAccounts = [...claudeAccounts, { id: `a${claudeAccounts.length + 1}`, name: msg.name }];
    if (msg.type === "claude.account.remove") claudeAccounts = claudeAccounts.filter((a) => a.id !== msg.id);
    return { settings, ...(daemon && { daemon }), claudeAccounts, jiraToken, ...(jiraTokenReset && { jiraTokenReset: true }) };
  });
  const el = document.createElement("div");
  const prompt = document.createElement("textarea");
  prompt.setAttribute("aria-label", "Prompt");
  prompt.setAttribute("data-prompt", "");
  Object.defineProperty(prompt, "offsetParent", { get: () => document.body });
  document.body.append(el, prompt);
  let bump = () => {};
  function Host() {
    let open = $state(true); const set = (next: any | ((prev: any) => any)) => (open = typeof next === "function" ? (next as (prev: any) => any)(open) : next);
    let changed = $state(0); const setChanged = (next: any | ((prev: any) => any)) => (changed = typeof next === "function" ? (next as (prev: any) => any)(changed) : next);
    bump = () => setChanged((n: any) => n + 1);
    let grouping = $state<TabGrouping>("project"); const setGrouping = (next: TabGrouping | ((prev: TabGrouping) => TabGrouping)) => (grouping = typeof next === "function" ? (next as (prev: TabGrouping) => TabGrouping)(grouping) : next);
    let compact = $state(false); const setCompact = (next: any | ((prev: any) => any)) => (compact = typeof next === "function" ? (next as (prev: any) => any)(compact) : next);
    let auto = $state<"off" | "1h" | "1d">("off"); const setAuto = (next: "off" | "1h" | "1d" | ((prev: "off" | "1h" | "1d") => "off" | "1h" | "1d")) => (auto = typeof next === "function" ? (next as (prev: "off" | "1h" | "1d") => "off" | "1h" | "1d")(auto) : next);
    return (
      hx(SettingsDialog, { get open() { return open; }, project: project, get changed() { return changed; }, sides: sides, docker: docker, onShortcuts: onShortcuts, onAddons: onAddons, onProjectSettings: onProjectSettings, push: { ...push, toggle }, request: request as never, get onClose() { return () => set(false); }, get tabCompact() { return compact; }, get onTabCompact() { return (on: boolean) => {
          onTabCompact(on);
          setCompact(on);
        }; }, get tabAutoClose() { return auto; }, get onTabAutoClose() { return (v: any) => {
          onTabAutoClose(v);
          setAuto(v);
        }; }, get tabGrouping() { return grouping; }, onRestartGuide: onRestartGuide, get onTabGrouping() { return (g: any) => {
          onTabGrouping(g);
          setGrouping(g);
        }; } })
    );
  }
  root = createRoot(el);
  root!.render(WithContext, { setup: () => AddonsContext.set(constant({ addons: testAddons, picks: {} })), child: Host() }); await settle();
  const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const pick = async (group: string) => void (await act(async () => q(`settings-group-${group}`)!.click()));
  return { bump: () => act(async () => bump()), refuse: (m: string, code?: string) => void ((refuse = m), (refuseCode = code)), calls, toggle, q, pick, prompt, onTabGrouping, onTabCompact, onTabAutoClose, onShortcuts, onAddons, onProjectSettings, onRestartGuide };
}

it("shows the Orchestration section with labelled controls, loaded from the daemon; Worker mode and the worker cap save and report errors", async () => {
  const { q, pick, calls } = await render();
  await pick("orchestration");
  expect(q("settings-dialog")?.textContent).toContain("Orchestration");
  expect(q("settings-orchestration-enabled")?.getAttribute("aria-checked")).toBe("false");
  expect(q("settings-orchestration-coordinatorPermissions")).toBeNull();
  expect((q("settings-orchestration-workerCap") as HTMLInputElement).value).toBe("4");
  expect(document.querySelector('label[for="settings-orchestration-workerCap"]')?.textContent).toBe("Maximum workers per tree");
  // Short accessible name; the hint is the description.
  const desc = (id: string) => document.getElementById(q(id)!.getAttribute("aria-describedby")!)?.textContent;
  expect(q("settings-orchestration-enabled")?.getAttribute("aria-label")).toBe("Enable orchestration");
  expect(desc("settings-orchestration-enabled")).toContain("start and supervise worker sessions");
  expect(desc("settings-orchestration-workerCap")).toContain("root coordinator's tree");
  expect(q("settings-orchestration-workerNotifications")?.getAttribute("aria-label")).toBe("Notifications from workers");
  expect(q("settings-orchestration-workerNotifications")?.getAttribute("aria-checked")).toBe("true");
  expect(desc("settings-orchestration-workerNotifications")).toContain("A permission request or question of a worker always notifies you.");
  expect(q("settings-orchestration-stallMinutes")).toBeNull();
  // Worker mode shows the daemon's value; picking Auto sends a patch of that field only.
  expect(q("settings-orchestration-workerMode")?.textContent).toContain("Coordinator's mode");
  expect(desc("settings-orchestration-workerMode")).toContain("still asks you on the worker_start card");
  await openSelect(q("settings-orchestration-workerMode")!);
  expect([...document.querySelectorAll("[role=option]")].map((o) => collapse(o.textContent))).toEqual(["Coordinator's mode", "Default", "Accept edits", "Plan", "Auto"]);
  await pickItem(document.querySelectorAll<HTMLElement>("[role=option]")[4]!);
  expect(calls.at(-1)).toEqual({ type: "settings.set", patch: { orchestration: { workerMode: "auto" } } });
  expect(q("settings-orchestration-workerMode")?.textContent).toContain("Auto");
  // An out-of-range cap shows the daemon's error in a Banner.
  const input = q("settings-orchestration-workerCap") as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "25");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  input.dispatchEvent(new FocusEvent("blur")); await settle();
  expect(q("banner-error")?.textContent).toContain("Maximum workers per tree must be a whole number");
});

type SwitchRow = { group: string; id: string; scope?: string; label?: string; ariaLabel?: string; text?: string[]; desc?: string; before: boolean; patch: object };
const SWITCHES: Record<string, SwitchRow> = {
  "orchestration enabled": { group: "orchestration", id: "orchestration-enabled", before: false, patch: { orchestration: { enabled: true } } },
  "Notifications from workers (GH-387)": { group: "orchestration", id: "orchestration-workerNotifications", before: true, patch: { orchestration: { workerNotifications: false } } },
  "Close finished workers (GH-574)": { group: "orchestration", id: "orchestration-closeFinished", ariaLabel: "Close finished workers", desc: "stops counting toward the worker limits", before: true, patch: { orchestration: { closeFinished: false } } },
  "Focus: Next for you (GH-305)": { group: "sessions", id: "focus-nextForYou", scope: "settings-features", text: ["Next for you", "nearly free, not free"], before: false, patch: { focus: { nextForYou: true } } },
  "Chat: Inline visualizations (GH-690)": { group: "sessions", id: "chat-visualize", scope: "settings-features", text: ["Inline visualizations"], before: true, patch: { chat: { visualize: false } } },
  "Terminal access (GH-709)": { group: "sessions", id: "terminalAccess-enabled", scope: "settings-features", text: ["Let sessions use open terminals"], before: true, patch: { terminalAccess: { enabled: false } } },
  "Fork subagents (GH-718)": { group: "sessions", id: "fork-enabled", scope: "settings-features", label: "Let the agent fork itself", text: ["The agent may start a subagent as a fork"], before: true, patch: { fork: { enabled: false } } },
  "Usage limits continue": { group: "sessions", id: "usageLimit-autoContinue", scope: "settings-usageLimit", text: ["Continue automatically after a usage limit resets", "A daemon restart drops scheduled continues"], before: true, patch: { usageLimit: { autoContinue: false } } },
  "Claude in Chrome (GH-514)": { group: "engines", id: "chrome-enabled", text: ["daemon's computer", "same claude.ai account"], before: false, patch: { chrome: { enabled: true } } },
  "warm commit message generator": { group: "files", id: "git-commitMessageWarm", desc: "Generate", before: false, patch: { git: { commitMessageWarm: true } } },
};
it.each(Object.entries(SWITCHES))("%s: shows its default and its switch sends a patch of that field only", async (_name, row) => {
  const { q, calls, pick } = await render();
  await pick(row.group);
  const sw = q(`settings-${row.id}`)!;
  if (row.ariaLabel) expect(sw.getAttribute("aria-label")).toBe(row.ariaLabel);
  if (row.label) expect(document.querySelector(`label[for="settings-${row.id}"]`)?.textContent).toBe(row.label);
  for (const t of row.text ?? []) expect((row.scope ? q(row.scope) : document.body)?.textContent).toContain(t);
  if (row.desc) expect(document.getElementById(sw.getAttribute("aria-describedby") ?? `settings-${row.id}-hint`)?.textContent).toContain(row.desc);
  expect(sw.getAttribute("aria-checked")).toBe(String(row.before));
  sw.click(); await settle();
  expect(calls.at(-1)).toEqual({ type: "settings.set", patch: row.patch });
  expect(q(`settings-${row.id}`)?.getAttribute("aria-checked")).toBe(String(!row.before));
});

it("Appearance: App name and icon row shows the built-in icon and name, Change saves a name and an emoji as app.name and app.icon", async () => {
  const { q, calls, pick } = await render();
  await pick("appearance");
  expect(q("settings-app-icon")!.querySelector("img")!.getAttribute("src")).toBe("/icon.svg");
  expect(q("settings-app-name")!.textContent).toBe("Claude UI");
  expect(q("settings-app-icon")!.textContent).toContain("every browser");
  q("settings-app-icon-change")!.click(); await settle();
  expect(q("label-dialog")).not.toBeNull();
  expect((q("label-name") as HTMLInputElement).placeholder).toBe("Claude UI");
  const type = (id: string, v: string) =>
    act(async () => {
      const i = q(id) as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(i, v);
      i.dispatchEvent(new Event("input", { bubbles: true }));
    });
  await type("label-name", " Work ");
  q("label-icon-emoji")!.click(); await settle();
  await type("label-emoji", "🚀");
  q("label-save")!.click(); await settle();
  expect(calls.at(-1)).toEqual({ type: "settings.set", patch: { app: { icon: "🚀", name: "Work" } } });
  expect(q("settings-app-icon")!.textContent).toContain("🚀");
  expect(q("settings-app-name")!.textContent).toBe("Work");
  expect(q("label-dialog")).toBeNull();
  q("settings-app-icon-change")!.click(); await settle();
  expect((q("label-name") as HTMLInputElement).value).toBe("Work");
  q("label-reset")!.click(); await settle();
  expect(calls.at(-1)).toEqual({ type: "settings.set", patch: { app: { icon: "", name: "" } } });
  expect(q("settings-app-name")!.textContent).toBe("Claude UI");
});

it("two fields edited before the refetch of the first save both keep their edit (GH-498)", { tags: ["regression"] }, async () => {
  const { q, calls, pick, bump } = await render();
  await pick("sessions");
  const type = async (id: string, v: string) => {
    const input = q(id) as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, v);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    return input;
  };
  const first = await type("settings-inlineTask-model", "sonnet");
  const second = await type("settings-inlineTask-openCodeModel", "p/m");
  first.dispatchEvent(new FocusEvent("blur")); await settle();
  await bump(); // settings_changed of the first save arrives: the dialog refetches
  expect((q("settings-inlineTask-openCodeModel") as HTMLInputElement).value).toBe("p/m");
  second.dispatchEvent(new FocusEvent("blur")); await settle();
  expect(calls.filter((c) => c.type === "settings.set").map((c) => (c as { patch: unknown }).patch)).toEqual([{ inlineTask: { model: "sonnet" } }, { inlineTask: { openCodeModel: "p/m" } }]);
});

it("Enter in a field commits it without a keypress that can activate the Back button the focus falls to on a phone (GH-500)", { tags: ["regression"] }, async () => {
  const { q, pick } = await render();
  await pick("jira");
  const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  q("settings-jira-url")!.dispatchEvent(enter); await settle();
  expect(enter.defaultPrevented).toBe(true);
  await pick("orchestration");
  const enter2 = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  q("settings-orchestration-workerCap")!.dispatchEvent(enter2); await settle();
  expect(enter2.defaultPrevented).toBe(true);
  expect(q("settings-panel")!.className).not.toContain("max-md:hidden");
});

it("Compact tabs is a switch that applies at once, and is disabled with a hint while grouping is None", async () => {
  const { q, calls, onTabCompact, pick } = await render();
  await pick("layout");
  const sw = q("settings-tabs-compact")!;
  expect(sw.getAttribute("role")).toBe("switch");
  expect(sw.getAttribute("aria-checked")).toBe("false");
  expect(document.getElementById("settings-tabs-compact-hint")?.textContent).toContain("Show each group as one chip");
  sw.click(); await settle();
  expect(onTabCompact).toHaveBeenCalledWith(true);
  expect(q("settings-tabs-compact")!.getAttribute("aria-checked")).toBe("true");
  await openSelect(q("settings-tabs-grouping")!);
  await pickItem(document.querySelectorAll<HTMLElement>("[role=option]")[2]!);
  expect(q("settings-tabs-compact")!.getAttribute("aria-disabled")).toBe("true");
  expect(document.getElementById("settings-tabs-compact-hint")?.textContent).toBe("Needs a tab grouping");
  onTabCompact.mockClear();
  q("settings-tabs-compact")!.click(); await settle();
  expect(onTabCompact).not.toHaveBeenCalled();
  expect(calls.some((c) => c.type === "settings.set")).toBe(false);
});

it("Tab grouping shows By project by default and picking By worktree applies at once without a daemon request", async () => {
  const { q, calls, onTabGrouping, pick } = await render();
  await pick("layout");
  expect(q("settings-tabs-grouping")?.textContent).toContain("By project");
  await openSelect(q("settings-tabs-grouping")!);
  expect([...document.querySelectorAll("[role=option]")].map((o) => collapse(o.textContent))).toEqual(["By project", "By worktree", "None"]);
  await pickItem(document.querySelectorAll<HTMLElement>("[role=option]")[1]!);
  expect(onTabGrouping).toHaveBeenCalledWith("worktree");
  expect(q("settings-tabs-grouping")?.textContent).toContain("By worktree");
  expect(calls.some((c) => c.type === "settings.set")).toBe(false);
});

it("the Tabs section shows while daemon settings load or fail", async () => {
  const { q, pick } = await render({ failGet: true });
  expect(q("banner-error")?.textContent).toContain("daemon unreachable");
  await pick("layout");
  expect(q("settings-tabs")).not.toBeNull();
});

it("Esc closes the dialog and the focus returns to the prompt box", async () => {
  const { q, prompt } = await render();
  document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
  await (new Promise((r) => setTimeout(r, 50))); await settle();
  expect(q("settings-dialog")).toBeNull();
  expect(document.activeElement).toBe(prompt);
});

it("shows Inline tasks under Sessions: switch, Claude model and OpenCode model, each saving its own patch (GH-734); the text fields are single-line inputs with a focus ring and 44px height on touch", async () => {
  const { q, calls, pick } = await render();
  await pick("sessions");
  const label = (id: string) => document.querySelector(`label[for="settings-inlineTask-${id}"]`)?.textContent;
  expect(label("enabled")).toBe("Let the agent run inline tasks");
  expect(label("model")).toBe("Claude model");
  expect(label("openCodeModel")).toBe("OpenCode model");
  expect(q("settings-inlineTask-enabled")?.getAttribute("aria-checked")).toBe("true");
  expect((q("settings-inlineTask-model") as HTMLInputElement).value).toBe("haiku");
  expect((q("settings-inlineTask-openCodeModel") as HTMLInputElement).value).toBe("");
  const type = async (id: string, value: string) => {
    const input = q(`settings-inlineTask-${id}`) as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    input.dispatchEvent(new FocusEvent("blur")); await settle();
  };
  q("settings-inlineTask-enabled")!.click(); await settle();
  expect(calls.at(-1)).toEqual({ type: "settings.set", patch: { inlineTask: { enabled: false } } });
  await type("model", "sonnet");
  expect(calls.at(-1)).toEqual({ type: "settings.set", patch: { inlineTask: { model: "sonnet" } } });
  await type("openCodeModel", "deepseek/deepseek-v4-flash");
  expect(calls.at(-1)).toEqual({ type: "settings.set", patch: { inlineTask: { openCodeModel: "deepseek/deepseek-v4-flash" } } });
  // Single-line inputs with a visible focus ring and 44px height on touch.
  for (const id of ["model", "openCodeModel"]) {
    const input = q(`settings-inlineTask-${id}`) as HTMLInputElement;
    expect(input.type).toBe("text");
    expect(input.className).toContain("focus-visible:ring-2");
    expect(input.className).toContain("max-md:h-11");
  }
});

it("Default diff view is a per-browser choice: picking Session changes saves it and sends no settings.set", async () => {
  localStorage.removeItem("claude-ui.diffMode");
  const { q, calls, pick } = await render();
  await pick("layout");
  expect(q("settings-diff-mode")?.textContent).toContain("Uncommitted");
  await openSelect(q("settings-diff-mode")!);
  await pickItem(document.querySelector<HTMLElement>("[data-testid=settings-diff-mode-session]")!);
  expect(localStorage.getItem("claude-ui.diffMode")).toBe("session");
  expect(q("settings-diff-mode")?.textContent).toContain("Session changes");
  expect(calls.some((c) => c.type === "settings.set")).toBe(false);
  localStorage.removeItem("claude-ui.diffMode");
});

it("Sidebar section: Merge sides of one repository mirrors the sidebar menu's option, on by default (GH-591); Show only sessions that need attention is the sidebar's own per-browser setting, off by default (GH-159); Group by is Worktree or Project, stored in the sidebarView object, applied at once and synced from the menu (GH-222, GH-333)", async () => {
  localStorage.clear();
  const { q, pick } = await render();
  await pick("layout");
  const merge = q("settings-sidebar-merge")!;
  expect(document.getElementById("settings-sidebar-merge-label")!.textContent).toBe("Merge sides of one repository");
  expect(merge.getAttribute("aria-checked")).toBe("true");
  merge.click(); await settle();
  expect(merge.getAttribute("aria-checked")).toBe("false");
  expect(JSON.parse(localStorage.getItem("claude-ui.sidebarView")!).merge).toBe(false);
  const sw = q("settings-sidebar-needs-attention")!;
  expect(q("settings-sidebar")!.textContent).toContain("Lists sessions that are running, need input, or finished or failed since you last saw them. Search still finds every session, and the one you have open stays listed.");
  expect(sw.getAttribute("aria-checked")).toBe("false");
  sw.click(); await settle();
  expect(sw.getAttribute("aria-checked")).toBe("true");
  expect(JSON.parse(localStorage.getItem("claude-ui.sidebarView")!).needsAttention).toBe(true);
  sw.click(); await settle();
  expect(JSON.parse(localStorage.getItem("claude-ui.sidebarView")!).needsAttention).toBe(false);
  expect(document.getElementById("settings-sidebar-layout-label")!.textContent).toBe("Group by");
  expect(q("settings-sidebar-layout")!.textContent).toContain("Worktree");
  await openSelect(q("settings-sidebar-layout")!);
  await pickItem(document.querySelector<HTMLElement>("[data-testid=settings-sidebar-layout-classic]")!);
  expect(JSON.parse(localStorage.getItem("claude-ui.sidebarView")!).layout).toBe("classic");
  expect(q("settings-sidebar-layout")!.textContent).toContain("Project");
  await saveSidebarView({ ...loadSidebarView(), layout: "default" }); await settle();
  expect(q("settings-sidebar-layout")!.textContent).toContain("Worktree");
  await saveSidebarView({ ...loadSidebarView(), layout: "classic" }); await settle();
  expect(q("settings-sidebar-layout")!.textContent).toContain("Project");
  localStorage.clear();
});

it("shows a Guide section whose Restart guide button calls onRestartGuide", async () => {
  const { q, onRestartGuide, pick } = await render();
  await pick("help");
  expect(q("settings-guide")!.textContent).toContain("Guided tour");
  expect(document.getElementById("settings-guide-tour-hint")!.textContent).toMatch(/Kept in this browser\.$/);
  const button = q("settings-guide-restart") as HTMLButtonElement;
  expect(button.textContent).toBe("Restart guide");
  expect(button.getAttribute("aria-describedby")).toBe("settings-guide-tour-hint");
  button.click(); await settle();
  expect(onRestartGuide).toHaveBeenCalledTimes(1);
});

it("lists the groups under category headings: App, Sessions, Integrations, System", async () => {
  const { q } = await render();
  const ids = [...document.querySelectorAll('[role=tab]')].map((t) => t.textContent);
  expect(ids).toEqual(["Appearance", "General", "Layout", "Sessions", "Orchestration", "Engines", "Jira", "Files & Git", "Sides", "Launcher", "Help & diagnostics"]);
  expect(q("settings-groups")?.getAttribute("role")).toBe("tablist");
  const heads = [...q("settings-groups")!.querySelectorAll('[data-testid^="settings-category-"]')];
  expect(heads.map((h) => h.textContent)).toEqual(["App", "Sessions", "Integrations", "System"]);
  expect(heads.every((h) => h.getAttribute("aria-hidden") === "true")).toBe(true);
  // Each heading sits right before the first group of its category.
  expect(q("settings-category-sessions")!.nextElementSibling).toBe(q("settings-group-sessions"));
});

it("General holds Timeline, Sending, Screen, Notifications, Keyboard, Addons and Recommendations; Layout holds Sidebar, Tabs and Changes; Help & diagnostics holds Guide and About (no daemon version from an older daemon)", async () => {
  const { q, pick } = await render();
  const order = () => [...q("settings-panel")!.querySelectorAll(":scope > section")].map((s) => s.getAttribute("data-testid"));
  await pick("general");
  expect(order()).toEqual(["settings-sending", "settings-timeline", "settings-screen", "settings-notifications", "settings-keyboard", "settings-addons", "settings-recs"]);
  await pick("layout");
  expect(order()).toEqual(["settings-sidebar", "settings-tabs", "settings-changes"]);
  expect(q("settings-terminal")).toBeNull();
  await pick("help");
  expect(order()).toEqual(["settings-guide", "settings-about", "settings-performance", "settings-browser-logs"]);
  expect(q("settings-about-web")).not.toBeNull();
  expect(q("settings-about-daemon")).toBeNull();
});

it("a remembered group id from before the merge opens the group that holds its section now", async () => {
  const OLD: [string, string][] = [["timeline", "General"], ["sending", "General"], ["screen", "General"], ["notifications", "General"], ["keyboard", "General"], ["addons", "General"], ["changes", "Layout"], ["sidebar", "Layout"], ["tabs", "Layout"], ["terminal", "Layout"], ["focus", "Sessions"], ["chat", "Sessions"], ["terminalAccess", "Sessions"], ["inlineTask", "Sessions"], ["fork", "Sessions"], ["usageLimit", "Sessions"], ["account", "Engines"], ["claude", "Engines"], ["opencode", "Engines"], ["chrome", "Engines"], ["git", "Files & Git"], ["history", "Files & Git"], ["open-in-app", "Files & Git"], ["performance", "Help & diagnostics"], ["about", "Help & diagnostics"], ["guide", "Help & diagnostics"]];
  for (const [old, now] of OLD) {
    await render({ group: old });
    expect(document.querySelector('[role=tab][aria-selected=true]')?.textContent, old).toBe(now);
    root?.unmount(); await settle();
    document.body.innerHTML = "";
  }
  for (const [id, now] of [["account", "Engines"], ["opencode", "Engines"], ["git", "Files & Git"]]) {
    saveGroup(id!);
    await render({ group: id });
    expect(document.querySelector('[role=tab][aria-selected=true]')?.textContent, id).toBe(now);
    root?.unmount(); await settle();
    document.body.innerHTML = "";
  }
});

it("lists Performance after Usage limits and before About: a switch sends its patch, and the results load from perf.report", async () => {
  const { q, pick, calls } = await render();
  await pick("help");
  const sw = q("settings-performance-monitor")!;
  expect(sw.getAttribute("aria-checked")).toBe("true");
  expect(calls.some((c) => c.type === "perf.report")).toBe(true);
  expect(q("perf-section")).toBeTruthy();
  sw.click(); await settle();
  expect(calls.find((c) => c.type === "settings.set")).toMatchObject({ patch: { performance: { monitor: false } } });
});

it("Jira (GH-447): URL, email for Cloud only, template; the token is write-only with Token set, Replace and Clear; Test connection names the user; no token-cleared notice (GH-487)", { tags: ["regression"] }, async () => {
  const { q, pick, calls } = await render();
  await pick("jira");
  expect(q("settings-jira-token-reset")).toBeNull();
  // Branch template and JQL sit in an Advanced block, collapsed by default.
  const adv = q("settings-jira-advanced-toggle")!;
  expect(adv.textContent).toContain("Advanced (2)");
  expect(adv.getAttribute("aria-expanded")).toBe("false");
  expect(q("settings-jira-template")!.closest("[hidden]")).not.toBeNull();
  expect(q("settings-jira-jql")!.closest("[hidden]")).not.toBeNull();
  expect(q("settings-jira-url")!.closest("[hidden]")).toBeNull();
  adv.click(); await settle();
  expect(adv.getAttribute("aria-expanded")).toBe("true");
  expect(q("settings-jira-template")!.closest("[hidden]")).toBeNull();
  expect(q("settings-jira-jql")!.closest("[hidden]")).toBeNull();
  const set = async (id: string, v: string) => {
    const input = (q(id) as HTMLInputElement);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, v);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    input.dispatchEvent(new FocusEvent("blur")); await settle();
  };
  expect(q("settings-jira-email")).toBeNull();
  expect((q("settings-jira-test") as HTMLButtonElement).disabled).toBe(true);
  await set("settings-jira-url", "https://acme.atlassian.net");
  expect(calls.filter((c) => c.type === "settings.set").at(-1)).toEqual({ type: "settings.set", patch: { jira: { url: "https://acme.atlassian.net" } } });
  expect(q("settings-jira-email")).not.toBeNull();
  expect(q("settings-jira-url-error")).toBeNull();
  // GH-451: a stored non-local http address stays shown, with the reason at the field.
  await set("settings-jira-url", "http://jira.example.com");
  expect(q("settings-jira-url-error")!.textContent).toContain("https");
  await set("settings-jira-url", "https://acme.atlassian.net");
  expect(q("settings-jira-url-error")).toBeNull();
  await set("settings-jira-email", "ann@example.com");
  expect(calls.filter((c) => c.type === "settings.set").at(-1)).toMatchObject({ patch: { jira: { email: "ann@example.com" } } });
  expect((q("settings-jira-jql") as HTMLInputElement).placeholder).toBe("assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC");
  await set("settings-jira-jql", " project = ABC ");
  expect(calls.filter((c) => c.type === "settings.set").at(-1)).toEqual({ type: "settings.set", patch: { jira: { jql: "project = ABC" } } });
  const token = (q("settings-jira-token") as HTMLInputElement);
  expect(token.type).toBe("password");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(token, "tok-123");
    token.dispatchEvent(new Event("input", { bubbles: true }));
  });
  q("settings-jira-token-save")!.click(); await settle();
  expect(calls.find((c) => c.type === "jira.token")).toEqual({ type: "jira.token", token: "tok-123" });
  expect(q("settings-jira-token-set")!.textContent).toBe("Token set");
  expect(q("settings-jira")!.textContent).not.toContain("tok-123");
  q("settings-jira-token-replace")!.click(); await settle();
  expect(q("settings-jira-token")).not.toBeNull();
  q("settings-jira-token-cancel")!.click(); await settle();
  q("settings-jira-test")!.click(); await settle();
  expect(q("settings-jira-test-result")!.textContent).toBe("Connected as Ann Example");
  q("settings-jira-token-clear")!.click(); await settle();
  expect(calls.filter((c) => c.type === "jira.token").at(-1)).toEqual({ type: "jira.token", token: null });
  expect(q("settings-jira-token-set")).toBeNull();
});

it("Jira: a token cleared by the security update says so under the token field until a token is saved (GH-487)", { tags: ["regression"] }, async () => {
  const { q, pick } = await render({ tokenReset: true });
  await pick("jira");
  expect(q("settings-jira-token-reset")!.textContent).toBe("Your saved token was cleared by a security update. Enter it again.");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(q("settings-jira-token"), "tok-123");
    q("settings-jira-token")!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  q("settings-jira-token-save")!.click(); await settle();
  expect(q("settings-jira-token-reset")).toBeNull();
});

it("General has Show recommendations, on by default; off is stored", async () => {
  localStorage.removeItem("claude-ui.recommendations");
  const { q, pick } = await render();
  await pick("general");
  expect(q("settings-recommendations")!.getAttribute("aria-checked")).toBe("true");
  q("settings-recommendations")!.click(); await settle();
  expect(q("settings-recommendations")!.getAttribute("aria-checked")).toBe("false");
  expect(JSON.parse(localStorage.getItem("claude-ui.recommendations")!).off).toBe(true);
  localStorage.removeItem("claude-ui.recommendations");
});

it("the Keyboard section's Customize button opens the shortcuts dialog", async () => {
  const { q, onShortcuts, pick } = await render();
  await pick("general");
  expect(q("settings-keyboard")?.textContent).toContain("Keyboard");
  q("settings-shortcuts")!.click(); await settle();
  expect(onShortcuts).toHaveBeenCalledOnce();
});

it("the Addons section's Manage button opens the Addons dialog", async () => {
  const { q, onAddons, pick } = await render();
  await pick("general");
  expect(q("settings-addons")?.textContent).toContain("Addons");
  q("settings-manage-addons")!.click(); await settle();
  expect(onAddons).toHaveBeenCalledOnce();
});

it("Keyboard has a Show shortcut tips switch, on by default, kept in this browser", async () => {
  localStorage.removeItem("claude-ui.key-tips");
  const { q, pick } = await render();
  await pick("general");
  expect(q("settings-key-tips")!.getAttribute("aria-checked")).toBe("true");
  q("settings-key-tips")!.click(); await settle();
  expect(q("settings-key-tips")!.getAttribute("aria-checked")).toBe("false");
  expect(JSON.parse(localStorage.getItem("claude-ui.key-tips")!).off).toBe(true);
  localStorage.removeItem("claude-ui.key-tips");
});

it("shows one group at a time: the first by default, picking another swaps the panel and the choice is remembered per browser", async () => {
  const { q, pick } = await render();
  expect(document.querySelector('[role=tab][aria-selected=true]')?.textContent).toBe("Appearance");
  expect(q("settings-appearance")).not.toBeNull();
  expect(q("settings-tabs")).toBeNull();
  expect(q("settings-panel")?.getAttribute("aria-labelledby")).toBe("settings-tab-appearance");
  await pick("layout");
  expect(q("settings-tabs")).not.toBeNull();
  expect(q("settings-appearance")).toBeNull();
  expect(localStorage.getItem("claude-ui.settingsGroup")).toBe("layout");
  root?.unmount(); await settle();
  document.body.innerHTML = "";
  const again = await render({ group: "layout" });
  expect(again.q("settings-tabs")).not.toBeNull();
  expect(document.querySelector('[role=tab][aria-selected=true]')?.textContent).toBe("Layout");
});

it("an unknown remembered group falls back to the first", async () => {
  const { q } = await render({ group: "nope" });
  expect(q("settings-appearance")).not.toBeNull();
});

it("arrow keys move through the groups (roving tabindex), Home and End jump, and the panel follows", async () => {
  const { q } = await render();
  const key = (k: string) => act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));
  q("settings-group-appearance")!.focus(); await settle();
  await key("ArrowDown");
  expect(document.activeElement).toBe(q("settings-group-general"));
  await key("ArrowDown");
  await key("ArrowDown");
  // The category heading between Layout and Sessions is skipped.
  expect(document.activeElement).toBe(q("settings-group-sessions"));
  expect(q("settings-group-sessions")!.getAttribute("aria-selected")).toBe("true");
  expect(q("settings-group-appearance")!.getAttribute("tabindex")).toBe("-1");
  expect(q("settings-group-sessions")!.getAttribute("tabindex")).toBe("0");
  expect(q("settings-features")).not.toBeNull();
  await key("ArrowDown");
  expect(document.activeElement).toBe(q("settings-group-orchestration"));
  await key("End");
  expect(document.activeElement).toBe(q("settings-group-help"));
  await key("ArrowDown");
  expect(document.activeElement).toBe(q("settings-group-appearance"));
  await key("ArrowUp");
  expect(document.activeElement).toBe(q("settings-group-help"));
  await key("Home");
  expect(document.activeElement).toBe(q("settings-group-appearance"));
});

it("tapping a group moves the focus to the Back button of the drilled-in panel", async () => {
  const { q, pick } = await render();
  await pick("layout");
  await (new Promise((r) => setTimeout(r, 50))); await settle();
  expect(document.activeElement).toBe(q("settings-back"));
});

it("the Back button shows on the drill-in panel and returns the focus to the group in the list", async () => {
  const { q, pick } = await render();
  await pick("layout");
  expect(collapse(q("settings-back")?.textContent)).toBe("Settings");
  expect(q("settings-groups")!.className).toContain("max-md:hidden");
  expect(q("settings-panel")!.className).not.toContain("max-md:hidden");
  q("settings-back")!.click(); await settle();
  await (new Promise((r) => setTimeout(r, 50))); await settle();
  expect(q("settings-groups")!.className).not.toContain("max-md:hidden");
  expect(q("settings-panel")!.className).toContain("max-md:hidden");
  expect(document.activeElement).toBe(q("settings-group-layout"));
});

it("Signal only is a per-browser switch in the Timeline group, off by default, that saves at once and sends no settings.set (GH-205)", async () => {
  localStorage.clear();
  const { q, calls } = await render({ group: "timeline" });
  const sw = q("settings-signal-only")!;
  expect(sw.getAttribute("role")).toBe("switch");
  expect(sw.getAttribute("aria-checked")).toBe("false");
  expect(q("settings-timeline")!.textContent).toContain("Kept in this browser.");
  expect(document.getElementById(sw.getAttribute("aria-describedby")!)?.textContent).toContain("in every session");
  sw.click(); await settle();
  expect(sw.getAttribute("aria-checked")).toBe("true");
  expect(loadSignalOnly()).toBe(true);
  expect(localStorage.getItem("claude-ui.signalOnly")).toBe("1");
  expect(calls.some((c) => c.type === "settings.set")).toBe(false);
  // The palette command and the shortcut write the same setting: the switch follows.
  await saveSignalOnly(false); await settle();
  expect(q("settings-signal-only")!.getAttribute("aria-checked")).toBe("false");
});

it("Show timestamps is a per-browser switch in the Timeline group, off by default, that saves at once and sends no settings.set (GH-1310)", async () => {
  localStorage.clear();
  const { q, calls } = await render({ group: "timeline" });
  const sw = q("settings-show-timestamps")!;
  expect(sw.getAttribute("role")).toBe("switch");
  expect(sw.getAttribute("aria-checked")).toBe("false");
  sw.click(); await settle();
  expect(sw.getAttribute("aria-checked")).toBe("true");
  expect(localStorage.getItem("claude-ui.timestamps")).toBe("show");
  expect(calls.some((c) => c.type === "settings.set")).toBe(false);
  sw.click(); await settle();
  expect(localStorage.getItem("claude-ui.timestamps")).toBeNull();
});

it("Show thinking is a per-browser switch in the Timeline group, off by default, that saves at once and sends no settings.set (GH-1311)", async () => {
  localStorage.clear();
  const { q, calls } = await render({ group: "timeline" });
  const sw = q("settings-show-thinking")!;
  expect(sw.getAttribute("role")).toBe("switch");
  expect(sw.getAttribute("aria-checked")).toBe("false");
  sw.click(); await settle();
  expect(sw.getAttribute("aria-checked")).toBe("true");
  expect(localStorage.getItem("claude-ui.thinking")).toBe("show");
  expect(calls.some((c) => c.type === "settings.set")).toBe(false);
  sw.click(); await settle();
  expect(localStorage.getItem("claude-ui.thinking")).toBeNull();
});

it("the Signal only key hint is the live binding of signal.toggle and follows a rebinding", async () => {
  localStorage.clear();
  resetAll();
  const { q } = await render({ group: "timeline" });
  expect(q("settings-signal-keys")?.textContent).toMatch(/Alt\+S$/);
  await bind("signal.toggle", "mod+alt+j"); await settle();
  expect(q("settings-signal-keys")?.textContent).toMatch(/Alt\+J$/);
  await bind("signal.toggle", null); await settle();
  expect(q("settings-signal-keys")).toBeNull();
  await resetAll(); await settle();
});

it("Tab from the group list reaches the first visible control of the panel, not the hidden phone Back button (GH-214)", async () => {
  const { q } = await render({ group: "timeline" });
  // jsdom has no Tailwind: hide the Back button the way `md:hidden` does from md up.
  q("settings-back")!.style.display = "none";
  q("settings-group-general")!.focus(); await settle();
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })); await settle();
  expect(document.activeElement).toBe(q("settings-send-mode"));
});

it("Settings > Notifications is a group with In-app, Push and Desktop rows, in that order (GH-158)", async () => {
  const { q, pick } = await render();
  await pick("general");
  expect(q("settings-notifications")?.querySelector("h3")?.textContent).toBe("Notifications");
  const rows = [...q("settings-notifications")!.querySelectorAll('[role="switch"]')].map((b) => b.getAttribute("data-testid"));
  expect(rows).toEqual(["settings-in-app", "settings-push", "settings-notifications-desktop"]);
});

it("the Push switch shows the browser's subscription and calls the toggle", async () => {
  const { q, pick, toggle } = await render({ push: { on: true, supported: true, busy: false, error: undefined } });
  await pick("general");
  expect(q("settings-push")?.getAttribute("aria-checked")).toBe("true");
  q("settings-push")!.click(); await settle();
  expect(toggle).toHaveBeenCalledTimes(1);
});

it("Push unsupported: aria-disabled with the reason, a click does nothing; an error is an alert under the row", async () => {
  const { q, pick, toggle } = await render({ push: { on: false, supported: false, busy: false, error: "blocked for this site" } });
  await pick("general");
  expect(q("settings-push")?.getAttribute("aria-disabled")).toBe("true");
  expect(document.getElementById(q("settings-push")!.getAttribute("aria-describedby")!)?.textContent).toContain("Web Push needs HTTPS or localhost");
  q("settings-push")!.click(); await settle();
  expect(toggle).not.toHaveBeenCalled();
  expect(q("settings-notifications")!.querySelector('[role="alert"]')?.textContent).toContain("blocked for this site");
});

it("the Desktop row names the daemon's host and writes notifications.desktop; without a host it says the daemon's computer", async () => {
  const { q, pick, calls } = await render();
  await pick("general");
  expect(q("settings-notifications")?.textContent).toContain("Desktop notifications on box");
  q("settings-notifications-desktop")!.click(); await settle();
  expect(calls.find((c) => c.type === "settings.set")).toMatchObject({ patch: { notifications: { desktop: false } } });
  expect(q("settings-notifications-desktop")?.getAttribute("aria-checked")).toBe("false");
});

it("no daemon host: the daemon's computer; --no-os-notify: the switch is aria-disabled with the flag hint and does not save", async () => {
  const a = await render({ daemon: null });
  await a.pick("general");
  expect(a.q("settings-notifications")?.textContent).toContain("Desktop notifications on the daemon's computer");
  root?.unmount(); await settle();
  document.body.innerHTML = "";
  const { q, pick, calls } = await render({ daemon: { host: "box", desktopForcedOff: true } });
  await pick("general");
  expect(q("settings-notifications-desktop")?.getAttribute("aria-disabled")).toBe("true");
  expect(q("settings-notifications")?.textContent).toContain("--no-os-notify");
  q("settings-notifications-desktop")!.click(); await settle();
  expect(calls.some((c) => c.type === "settings.set")).toBe(false);
});

it("the In-app switch is on by default, writes the per-browser choice and tells the page", async () => {
  localStorage.removeItem("claude-ui.inAppNotifications");
  const heard: boolean[] = [];
  const on = (e: Event) => heard.push((e as CustomEvent<boolean>).detail);
  window.addEventListener("claude-ui:in-app", on);
  const { q, pick } = await render();
  await pick("general");
  expect(q("settings-in-app")?.getAttribute("aria-checked")).toBe("true");
  expect(document.getElementById(q("settings-in-app")!.getAttribute("aria-describedby")!)?.textContent).toContain("Kept in this browser");
  q("settings-in-app")!.click(); await settle();
  expect(localStorage.getItem("claude-ui.inAppNotifications")).toBe("off");
  expect(q("settings-in-app")?.getAttribute("aria-checked")).toBe("false");
  expect(heard).toEqual([false]);
  q("settings-in-app")!.click(); await settle();
  expect(heard).toEqual([false, true]);
  window.removeEventListener("claude-ui:in-app", on);
});

it("Help & about, the last group, shows the web version and the daemon's as selectable text, with no extra request", async () => {
  const { q, pick, calls } = await render({ daemon: { host: "box", version: "1.2.3" } });
  const before = calls.length;
  await pick("help");
  const about = q("settings-about")!;
  expect(about.textContent).toContain("Web app");
  expect(q("settings-about-web")!.textContent).toBe(WEB_VERSION);
  expect(q("settings-about-daemon")!.textContent).toBe("1.2.3");
  expect(getComputedStyle(q("settings-about-web")!).userSelect).not.toBe("none");
  expect(calls.slice(before).filter((c) => c.type !== "perf.report")).toEqual([]);
});

it("the Sending section leads General, before Timeline, and holds the per-browser send mode, steer by default, sending no settings.set", async () => {
  localStorage.removeItem("claude-ui.sendMode");
  const { q, calls, pick } = await render();
  await pick("general");
  expect(q("settings-sending")!.nextElementSibling).toBe(q("settings-timeline"));
  expect(q("settings-sending")!.textContent).toContain("While Claude works, Enter");
  expect(q("settings-sending")!.textContent).toContain("Kept in this browser.");
  expect(q("settings-send-mode")?.textContent).toContain("Steers the turn");
  await openSelect(q("settings-send-mode")!);
  await pickItem(document.querySelector<HTMLElement>("[data-testid=settings-send-mode-queue]")!);
  expect(localStorage.getItem("claude-ui.sendMode")).toBe("queue");
  expect(q("settings-send-mode")?.textContent).toContain("Queues the message");
  expect(calls.some((c) => c.type === "settings.set")).toBe(false);
  localStorage.removeItem("claude-ui.sendMode");
});

it("Usage limits: Usage ring shows is a per-browser choice, Highest usage by default, and sends no settings.set", async () => {
  localStorage.removeItem("claude-ui.usageRing");
  const { q, calls, pick } = await render();
  await pick("sessions");
  expect(q("settings-usage-ring")?.textContent).toContain("Highest usage");
  await openSelect(q("settings-usage-ring")!);
  await pickItem(document.querySelector<HTMLElement>("[data-testid=settings-usage-ring-weekly]")!);
  expect(localStorage.getItem("claude-ui.usageRing")).toBe("weekly");
  expect(q("settings-usage-ring")?.textContent).toContain("Weekly");
  expect(calls.some((c) => c.type === "settings.set")).toBe(false);
  localStorage.removeItem("claude-ui.usageRing");
});

it("GH-378 Settings > Layout > Tabs has Auto-close idle tabs after (Off, 1 hour, 1 day), shows the value and calls onTabAutoClose", async () => {
  const { q, calls, onTabAutoClose, pick } = await render();
  await pick("layout");
  expect(document.getElementById("settings-tabs-autoclose-label")?.textContent).toBe("Auto-close idle tabs after");
  expect(q("settings-tabs-autoclose")?.textContent).toContain("Off");
  await openSelect(q("settings-tabs-autoclose")!);
  expect([...document.querySelectorAll("[role=option]")].map((o) => collapse(o.textContent))).toEqual(["Off", "1 hour", "1 day"]);
  await pickItem(document.querySelectorAll<HTMLElement>("[role=option]")[1]!);
  expect(onTabAutoClose).toHaveBeenCalledWith("1h");
  expect(q("settings-tabs-autoclose")?.textContent).toContain("1 hour");
  expect(calls.some((c) => c.type === "settings.set")).toBe(false);
});

it("Settings > General > Screen has the Keep screen awake switches; unsupported here: held with the reason, choice still stored (GH-361)", async () => {
  localStorage.removeItem("claude-ui.keepAwake");
  const { q, pick } = await render();
  await pick("general");
  expect(q("settings-screen")?.querySelector("h3")?.textContent).toBe("Screen");
  // jsdom has no wake lock API.
  expect(q("settings-keep-awake")!.getAttribute("aria-disabled")).toBe("true");
  expect(q("settings-screen")!.textContent).toContain("needs HTTPS or localhost");
  q("settings-keep-awake")!.click(); await settle();
  expect(loadKeepAwake().on).toBe(false);
});

it("Screen switches write the store; the sub-switch is held while the main one is off (GH-361)", async () => {
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
  Object.defineProperty(navigator, "wakeLock", { value: { request: async () => ({}) }, configurable: true });
  try {
    saveKeepAwake({ on: false, onlyRunning: false });
    const { q, pick } = await render();
    await pick("general");
    expect(q("settings-keep-awake-running")!.getAttribute("aria-disabled")).toBe("true");
    q("settings-keep-awake")!.click(); await settle();
    expect(loadKeepAwake()).toEqual({ on: true, onlyRunning: false });
    expect(q("settings-keep-awake")!.getAttribute("aria-checked")).toBe("true");
    expect(q("settings-keep-awake-running")!.getAttribute("aria-disabled")).toBe("false");
    q("settings-keep-awake-running")!.click(); await settle();
    expect(loadKeepAwake()).toEqual({ on: true, onlyRunning: true });
  } finally {
    delete (navigator as { wakeLock?: unknown }).wakeLock;
    Object.defineProperty(window, "isSecureContext", { value: undefined, configurable: true });
    localStorage.removeItem("claude-ui.keepAwake");
  }
});

const KA = { host: "box", keepAwake: { supported: true } };
const sets = (calls: Request[]) => calls.filter((c) => c.type === "settings.set").map((c) => (c as { patch: unknown }).patch);

it("General › Screen: Keep computer awake is off by default, shows the lid hint and sends power.keepAwake only (GH-523)", async () => {
  const { q, pick, calls } = await render({ daemon: KA });
  await pick("general");
  expect(q("settings-computer-awake")!.getAttribute("aria-checked")).toBe("false");
  expect(q("settings-screen")!.textContent).toContain("Keep computer awake");
  expect(q("settings-screen")!.textContent).toContain("Closing the lid can still sleep a laptop");
  q("settings-computer-awake")!.click(); await settle();
  expect(sets(calls)).toEqual([{ power: { keepAwake: true } }]);
  expect(q("settings-computer-awake")!.getAttribute("aria-checked")).toBe("true");
});

it('Keep computer awake is disabled with "Not supported on this system" when the daemon cannot hold it (GH-523)', async () => {
  const { q, pick, calls } = await render({ daemon: { host: "box", keepAwake: { supported: false } } });
  await pick("general");
  expect(q("settings-computer-awake")!.getAttribute("aria-disabled")).toBe("true");
  expect(q("settings-screen")!.textContent).toContain("Not supported on this system");
  q("settings-computer-awake")!.click(); await settle();
  expect(sets(calls)).toEqual([]);
});

it("a failed inhibitor keeps the switch on and shows the daemon's error (GH-523)", async () => {
  const { q, pick } = await render({ daemon: { host: "box", keepAwake: { supported: true, error: "caffeinate: exited with 1" } } });
  await pick("general");
  q("settings-computer-awake")!.click(); await settle();
  expect(q("settings-computer-awake")!.getAttribute("aria-checked")).toBe("true");
  expect(q("settings-computer-awake-error")!.textContent).toBe("Could not keep this computer awake: caffeinate: exited with 1");
});

it("turning Keep screen awake on and off also sends power.keepAwake (GH-523)", async () => {
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
  Object.defineProperty(navigator, "wakeLock", { value: { request: async () => ({}) }, configurable: true });
  try {
    saveKeepAwake({ on: false, onlyRunning: false });
    const { q, pick, calls } = await render({ daemon: KA });
    await pick("general");
    q("settings-keep-awake")!.click(); await settle();
    q("settings-keep-awake")!.click(); await settle();
    expect(sets(calls)).toEqual([{ power: { keepAwake: true } }, { power: { keepAwake: false } }]);
  } finally {
    delete (navigator as { wakeLock?: unknown }).wakeLock;
    Object.defineProperty(window, "isSecureContext", { value: undefined, configurable: true });
    localStorage.removeItem("claude-ui.keepAwake");
  }
});

it("Keep screen awake sends no power patch when the daemon cannot keep its computer awake (GH-523)", async () => {
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
  Object.defineProperty(navigator, "wakeLock", { value: { request: async () => ({}) }, configurable: true });
  try {
    saveKeepAwake({ on: false, onlyRunning: false });
    const { q, pick, calls } = await render({ daemon: { host: "box", keepAwake: { supported: false } } });
    await pick("general");
    q("settings-keep-awake")!.click(); await settle();
    expect(sets(calls)).toEqual([]);
  } finally {
    delete (navigator as { wakeLock?: unknown }).wakeLock;
    Object.defineProperty(window, "isSecureContext", { value: undefined, configurable: true });
    localStorage.removeItem("claude-ui.keepAwake");
  }
});

it("an older daemon shows no Keep computer awake row (GH-523), no Launcher group (GH-553) and no App icon row", async () => {
  const { q, pick } = await render({ legacy: true });
  expect(q("settings-group-launcher")).toBeNull();
  await pick("general");
  expect(q("settings-computer-awake")).toBeNull();
  await pick("appearance");
  expect(q("settings-appearance")).not.toBeNull();
  expect(q("settings-app-icon")).toBeNull();
});

it("Settings › Git shows the six settings with VS Code's labels and defaults; five sit in a collapsed Advanced block", async () => {
  const { q, pick } = await render();
  await pick("files");
  expect(q("settings-git-intro")?.textContent).toContain("Same settings as VS Code's Git extension");
  const label = (k: string) => document.querySelector(`label[for="settings-git-${k}"]`)?.textContent ?? q(`settings-git-${k}`)?.querySelector("[id$=-label]")?.textContent;
  expect(["autoRepositoryDetection", "repositoryScanIgnoredFolders", "scanRepositories", "ignoredRepositories", "detectSubmodules", "ignoreSubmodules"].map(label)).toEqual(["Auto repository detection", "Repository scan ignored folders", "Scan repositories", "Ignored repositories", "Detect submodules", "Ignore submodules"]);
  expect(q("settings-git-autoRepositoryDetection")?.textContent).toContain("true");
  expect(q("settings-git-repositoryScanIgnoredFolders")?.querySelectorAll('[data-testid$="-item"]')).toHaveLength(1);
  expect(q("settings-git-repositoryScanIgnoredFolders")?.textContent).toContain("node_modules");
  expect(q("settings-git-scanRepositories")?.querySelectorAll('[data-testid$="-item"]')).toHaveLength(0);
  expect(q("settings-git-detectSubmodules")?.getAttribute("aria-checked")).toBe("true");
  expect(q("settings-git-ignoreSubmodules")?.getAttribute("aria-checked")).toBe("false");
  const toggle = q("settings-git-advanced-toggle")!;
  expect(toggle.textContent).toContain("Advanced (5)");
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(q("settings-git-detectSubmodules")!.closest("[hidden]")).not.toBeNull();
  expect(q("settings-git-autoRepositoryDetection")!.closest("[hidden]")).toBeNull();
  toggle.click(); await settle();
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(q("settings-git-detectSubmodules")!.closest("[hidden]")).toBeNull();
});

it("Settings › Git: the commit message engine saves; OpenCode without a model warns and holds the warm switch off", async () => {
  const { q, pick, calls } = await render();
  await pick("files");
  expect(q("settings-git-commitMessageEngine")?.textContent).toContain("Claude");
  expect((q("settings-git-commitMessageModel") as HTMLInputElement).placeholder).toBe("haiku");
  expect(q("settings-git-modelMissing")).toBeNull();
  await openSelect(q("settings-git-commitMessageEngine")!);
  await pickItem(q("settings-git-commitMessageEngine-opencode")!);
  expect(calls.filter((c) => c.type === "settings.set").at(-1)).toEqual({ type: "settings.set", patch: { git: { commitMessageEngine: "opencode" } } });
  expect(q("settings-git-modelMissing")?.textContent).toContain("Pick a model");
  expect(q("settings-git-commitMessageWarm")?.getAttribute("aria-disabled")).toBe("true");
  q("settings-git-commitMessageWarm")!.click(); await settle();
  expect(calls.filter((c) => c.type === "settings.set").at(-1)).toEqual({ type: "settings.set", patch: { git: { commitMessageEngine: "opencode" } } });
  expect(document.getElementById("settings-git-commitMessageWarm-hint")?.textContent).toContain("The engine is OpenCode");
});

it("Auto repository detection saves true/false as booleans and subFolders as a string", async () => {
  const { q, pick, calls } = await render();
  await pick("files");
  const choose = async (v: string) => {
    await openSelect(q("settings-git-autoRepositoryDetection")!);
    await pickItem(document.querySelector<HTMLElement>(`[data-testid="settings-git-autoRepositoryDetection-${v}"]`)!);
    return calls.filter((c) => c.type === "settings.set").at(-1);
  };
  expect(await choose("false")).toEqual({ type: "settings.set", patch: { git: { autoRepositoryDetection: false } } });
  expect(await choose("subFolders")).toEqual({ type: "settings.set", patch: { git: { autoRepositoryDetection: "subFolders" } } });
  expect(await choose("true")).toEqual({ type: "settings.set", patch: { git: { autoRepositoryDetection: true } } });
});

const typeInto = async (el: HTMLInputElement, v: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const key = async (el: HTMLElement, k: string) => void (await act(async () => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }))));

it("a list setting adds, edits and removes an item, saving the whole array each time", async () => {
  const { q, pick, calls } = await render();
  await pick("files");
  const id = "settings-git-repositoryScanIgnoredFolders";
  const sets = () => calls.filter((c) => c.type === "settings.set");
  q(`${id}-add`)!.click(); await settle();
  await typeInto(q(`${id}-input`) as HTMLInputElement, "dist");
  await key(q(`${id}-input`)!, "Enter");
  expect(sets().at(-1)).toEqual({ type: "settings.set", patch: { git: { repositoryScanIgnoredFolders: ["node_modules", "dist"] } } });
  expect(q(`${id}-input`)).toBeNull();
  q(`${id}`)!.querySelectorAll<HTMLElement>(`[data-testid="${id}-edit"]`)[0]!.click(); await settle();
  expect((q(`${id}-input`) as HTMLInputElement).value).toBe("node_modules");
  await typeInto(q(`${id}-input`) as HTMLInputElement, "vendor");
  q(`${id}-ok`)!.click(); await settle();
  expect(sets().at(-1)).toMatchObject({ patch: { git: { repositoryScanIgnoredFolders: ["vendor", "dist"] } } });
  q(`${id}`)!.querySelectorAll<HTMLElement>(`[data-testid="${id}-remove"]`)[0]!.click(); await settle();
  expect(sets().at(-1)).toMatchObject({ patch: { git: { repositoryScanIgnoredFolders: ["dist"] } } });
  const n = sets().length;
  q(`${id}-add`)!.click(); await settle();
  await typeInto(q(`${id}-input`) as HTMLInputElement, "zzz");
  await key(q(`${id}-input`)!, "Escape");
  expect(q(`${id}-input`)).toBeNull();
  q(`${id}-add`)!.click(); await settle();
  q(`${id}-cancel`)!.click(); await settle();
  expect(sets()).toHaveLength(n);
});

it("a refused list entry keeps the input open and shows the daemon's message", async () => {
  const { q, pick, refuse } = await render();
  await pick("files");
  const id = "settings-git-scanRepositories";
  refuse("Scan repositories must be at most 50 relative paths without .. or .git, of at most 260 characters");
  q(`${id}-add`)!.click(); await settle();
  await typeInto(q(`${id}-input`) as HTMLInputElement, "../x");
  q(`${id}-ok`)!.click(); await settle();
  expect(q(`${id}-input`)).not.toBeNull();
  expect(q("settings-dialog")?.textContent).toContain("Scan repositories must be");
});

it("list buttons are 44px below md", async () => {
  const { q, pick } = await render();
  await pick("files");
  const id = "settings-git-repositoryScanIgnoredFolders";
  expect(q(`${id}-edit`)!.className).toContain("max-md:size-11");
  expect(q(`${id}-remove`)!.className).toContain("max-md:size-11");
  expect(q(`${id}-add`)!.className).toContain("max-md:h-11");
  q(`${id}-add`)!.click(); await settle();
  expect(q(`${id}-ok`)!.className).toContain("max-md:h-11");
  expect(q(`${id}-input`)!.className).toContain("max-md:h-11");
});

it("Appearance (GH-468): the theme list has 8 themes in order, each with a swatch; Dracula says dark only; a pick recolours without reload and is kept", async () => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.classList.remove("dark");
  const { q } = await render();
  expect(q("settings-appearance")!.querySelector("h3")?.textContent).toBe("Appearance");
  expect(q("settings-theme")!.querySelector('[data-testid="settings-theme-swatch"]')).not.toBeNull();
  expect(q("settings-theme")!.textContent).toContain("Default");
  await openSelect(q("settings-theme")!);
  const items = [...document.querySelectorAll('[role=option]')];
  expect(items.map((i) => squash(i.textContent))).toEqual(["Default", "Catppuccin", "Tokyo Night", "Solarized", "Nord", "Dracula" + "dark only", "One", "Neon"].map(squash));
  for (const i of items) expect(i.querySelector('[data-testid="settings-theme-swatch"]')).not.toBeNull();
  expect(q("settings-theme-dracula")!.textContent).toContain("dark only");
  expect(q("settings-theme-nord")!.textContent).not.toContain("dark only");
  await pickItem(q("settings-theme-catppuccin")!);
  expect(document.documentElement.getAttribute("data-theme")).toBe("catppuccin");
  expect(localStorage.getItem("claude-ui.colorTheme")).toBe("catppuccin");
  expect(q("settings-theme")!.textContent).toContain("Catppuccin");
});

it("Appearance: a theme with options shows one switch per option; toggling applies data-opt-rain and is kept", async () => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-opt-rain");
  document.documentElement.removeAttribute("data-opt-rain-light");
  const { q } = await render();
  expect(q("settings-theme-option-rain")).toBeNull();
  await openSelect(q("settings-theme")!);
  await pickItem(q("settings-theme-neon")!);
  const sw = q("settings-theme-option-rain")!;
  expect(sw.getAttribute("aria-checked")).toBe("true");
  expect(document.documentElement.getAttribute("data-opt-rain")).toBe("on");
  expect(q("settings-theme-option-rain-light")!.getAttribute("aria-checked")).toBe("false");
  expect(document.documentElement.getAttribute("data-opt-rain-light")).toBe("off");
  sw.click(); await settle();
  expect(q("settings-theme-option-rain")!.getAttribute("aria-checked")).toBe("false");
  expect(document.documentElement.getAttribute("data-opt-rain")).toBe("off");
  expect(JSON.parse(localStorage.getItem("claude-ui.theme-options")!)).toEqual({ neon: { rain: false } });
  await openSelect(q("settings-theme")!);
  await pickItem(q("settings-theme-nord")!);
  expect(q("settings-theme-option-rain")).toBeNull();
  expect(document.documentElement.hasAttribute("data-opt-rain")).toBe(false);
  expect(document.documentElement.hasAttribute("data-opt-rain-light")).toBe(false);
  document.documentElement.removeAttribute("data-theme");
});

it("Appearance (GH-868): an addon theme's typed options show a select, a slider with its value and a colour input; each applies --opt-<id> and is kept; a bad stored value shows the default", async () => {
  localStorage.clear();
  const palette = Object.fromEntries(["bg", "card", "side", "fg", "muted", "border", "primary", "pfg", "kw", "str", "fn", "type", "num", "cmt", "varc", "err", "warn", "ok", "info"].map((k) => [k, "#101010"]));
  testAddons = [
    {
      name: "acme", source: { kind: "local", path: "/x" }, approved: [], state: "enabled", base: "/addon/aa/acme/",
      manifest: {
        name: "acme", version: "1", description: "", capabilities: [], views: [], commands: [], renderers: [],
        themes: [
          {
            id: "void", name: "Void", dark: palette, light: palette,
            options: [
              { id: "mood", label: "Mood", type: "select", choices: [{ value: "calm", label: "Calm" }, { value: "storm", label: "Storm" }], default: "calm" },
              { id: "density", label: "Density", type: "range", min: 0, max: 1, step: 0.1, default: 0.5 },
              { id: "tint", label: "Tint", type: "color", default: "#aa00ff" },
              { id: "glow", label: "Glow", default: false },
            ],
          },
        ],
      },
    } as AddonInfo,
  ];
  localStorage.setItem("claude-ui.colorTheme", "addon:acme:void");
  localStorage.setItem("claude-ui.theme-options", JSON.stringify({ "addon:acme:void": { density: 9, tint: "red" } }));
  const html = document.documentElement;
  html.setAttribute("data-theme", "addon:acme:void");
  applyAddonThemes(addonThemes(testAddons)); // App does this when the addons arrive
  const { q } = await render();
  const slider = q("settings-theme-option-density") as HTMLInputElement;
  expect(slider.type).toBe("range");
  expect(slider.value).toBe("0.5"); // stored 9 is outside 0..1: the default
  expect(q("settings-theme-option-density-value")!.textContent).toBe("0.5");
  expect((q("settings-theme-option-tint") as HTMLInputElement).value).toBe("#aa00ff"); // stored "red" is not #rrggbb
  expect(q("settings-theme-option-mood")!.textContent).toContain("Calm");
  expect(q("settings-theme-option-glow")!.getAttribute("aria-checked")).toBe("false");
  expect(html.style.getPropertyValue("--opt-mood")).toBe("calm");
  expect(html.getAttribute("data-opt-mood")).toBe("calm");
  expect(html.style.getPropertyValue("--opt-glow")).toBe("0");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, "0.8");
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(html.style.getPropertyValue("--opt-density")).toBe("0.8");
  expect(q("settings-theme-option-density-value")!.textContent).toBe("0.8");
  const tint = q("settings-theme-option-tint") as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(tint, "#00ff88");
    tint.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(html.style.getPropertyValue("--opt-tint")).toBe("#00ff88");
  await openSelect(q("settings-theme-option-mood")!);
  await pickItem(q("settings-theme-option-mood-storm")!);
  expect(html.getAttribute("data-opt-mood")).toBe("storm");
  expect(html.style.getPropertyValue("--opt-mood")).toBe("storm");
  expect(JSON.parse(localStorage.getItem("claude-ui.theme-options")!)).toEqual({ "addon:acme:void": { density: 0.8, tint: "#00ff88", mood: "storm" } });
  html.removeAttribute("data-theme");
  applyAddonThemes([]);
  for (const n of ["mood", "density", "tint", "glow"]) (html.removeAttribute(`data-opt-${n}`), html.style.removeProperty(`--opt-${n}`));
});

it("Appearance (GH-468): Dracula in light mode shows the warning; dark mode does not", async () => {
  localStorage.clear();
  document.documentElement.classList.remove("dark");
  const { q } = await render();
  await openSelect(q("settings-theme")!);
  await pickItem(q("settings-theme-dracula")!);
  expect(q("settings-theme-dracula-warning")!.textContent).toBe("Dracula has no light colors: light mode shows Default.");
  await document.documentElement.classList.add("dark"); await settle();
  expect(q("settings-theme-dracula-warning")).toBeNull();
  document.documentElement.classList.remove("dark");
  document.documentElement.removeAttribute("data-theme");
});

const LOCAL = { id: "local", label: "Windows", state: "ready" } as const;

it("Sides group: always shown with the row of this machine; a daemon that lists no side gets a fallback row", async () => {
  const none = await render({});
  await none.pick("sides");
  expect(none.q("settings-side-local")?.textContent).toContain("This machine");
  document.body.innerHTML = "";
  const a = await render({ sides: [LOCAL] });
  await a.pick("sides");
  expect(a.q("settings-side-local")?.textContent).toContain("Windows");
  expect(a.q("settings-side-start-local")).toBeNull();
  expect(a.q("settings-sides")?.textContent).toContain("No WSL distro or container");
});

it("Sides group (GH-515): the pencil opens the Label dialog; Save patches the whole sides map and the row shows the new name", async () => {
  const { q, pick, calls } = await render({ sides: [LOCAL, { id: "wsl:Ubuntu", label: "WSL: Ubuntu", state: "ready", autoStart: true }] });
  await pick("sides");
  q("settings-side-edit-local")!.click(); await settle();
  const name = q("label-name") as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Laptop");
    name.dispatchEvent(new Event("input", { bubbles: true }));
  });
  q("label-save")!.click(); await settle();
  expect(calls.at(-1)).toEqual({ type: "settings.set", patch: { labels: { sides: { local: { name: "Laptop" } } } } });
  expect(q("settings-side-local")?.textContent).toContain("Laptop");
  expect(q("settings-side-local")?.textContent).toContain("Windows");
});

it("Sides group: a row per side with state; the switches send side.prefs; Update automatically is held while start is off", async () => {
  const { q, pick, calls } = await render({
    sides: [LOCAL, { id: "wsl:Ubuntu", label: "WSL: Ubuntu", state: "ready", autoStart: true }, { id: "docker:dev", label: "Docker: dev", state: "off", missing: true }, { id: "wsl:Old", label: "WSL: Old", state: "starting", autoStart: true, autoUpdate: false }],
  });
  await pick("sides");
  expect(q("settings-side-wsl:Ubuntu")?.textContent).toContain("WSL: Ubuntu");
  expect(q("settings-side-wsl:Ubuntu")?.textContent).toContain("Running");
  expect(q("settings-side-docker:dev")?.textContent).toContain("Not running");
  expect(q("settings-side-wsl:Old")?.textContent).toContain("Starting…");
  expect(q("settings-side-start-wsl:Ubuntu")?.getAttribute("aria-checked")).toBe("true");
  expect(q("settings-side-start-docker:dev")?.getAttribute("aria-checked")).toBe("false");
  expect(q("settings-side-update-wsl:Ubuntu")?.getAttribute("aria-checked")).toBe("true");
  expect(q("settings-side-update-wsl:Old")?.getAttribute("aria-checked")).toBe("false");
  expect(q("settings-side-update-docker:dev")?.getAttribute("aria-disabled")).toBe("true");
  q("settings-side-start-wsl:Ubuntu")!.click(); await settle();
  expect(calls.at(-1)).toEqual({ type: "side.prefs", side: "wsl:Ubuntu", start: false });
  q("settings-side-start-docker:dev")!.click(); await settle();
  expect(calls.at(-1)).toEqual({ type: "side.prefs", side: "docker:dev", start: true });
  q("settings-side-update-wsl:Old")!.click(); await settle();
  expect(calls.at(-1)).toEqual({ type: "side.prefs", side: "wsl:Old", update: true });
  const n = calls.length;
  q("settings-side-update-docker:dev")!.click(); await settle();
  expect(calls).toHaveLength(n);
});

it("Sides group: an SSH row with a message has a Retry button that sends side.start; a running row has none", async () => {
  const { q, pick, calls } = await render({ sides: [LOCAL, { id: "ssh:box", label: "SSH: box", state: "off", message: "SSH: box stopped. Retry to start it again." }, { id: "ssh:two", label: "SSH: two", state: "ready" }] });
  await pick("sides");
  expect(q("settings-side-retry-ssh:two")).toBeNull();
  const n = calls.length;
  q("settings-side-retry-ssh:box")!.click(); await settle();
  expect(calls.slice(n)).toContainEqual(expect.objectContaining({ type: "side.start", side: "ssh:box" }));
});

it("Sides group: a version mismatch shows its text; Update (side.updateRemote) only when the remote is older", async () => {
  const mm = (remoteOlder: boolean) => ({ local: "2.0.0", remote: "1.0.0", localSchema: [2, 2] as [number, number], remoteOlder });
  const { q, pick, calls } = await render({ sides: [LOCAL, { id: "ssh:old", label: "SSH: old", state: "error", mismatch: mm(true) }, { id: "ssh:new", label: "SSH: new", state: "error", mismatch: mm(false) }] });
  await pick("sides");
  expect(q("settings-side-ssh:old")?.textContent).toContain("Claude UI 1.0.0 there, 2.0.0 here: they cannot work together.");
  expect(q("settings-side-update-remote-ssh:new")).toBeNull();
  const n = calls.length;
  q("settings-side-update-remote-ssh:old")!.click(); await settle();
  expect(calls.slice(n)).toContainEqual({ type: "side.updateRemote", side: "ssh:old" });
});

it("Appearance (GH-510): Language offers System, English, Tiếng Việt; a pick applies at once and is kept", async () => {
  localStorage.clear();
  const { q } = await render();
  expect(q("settings-language")!.textContent).toContain("System");
  await openSelect(q("settings-language")!);
  expect([...document.querySelectorAll('[data-testid^="settings-language-"][role=option]')].map((i) => collapse(i.textContent))).toEqual(["System", "English", "Tiếng Việt"]);
  await pickItem(q("settings-language-vi")!);
  expect(document.documentElement.lang).toBe("vi");
  expect(localStorage.getItem("claude-ui.locale")).toBe("vi");
  expect(q("settings-language")!.textContent).toContain("Tiếng Việt");
  expect(document.getElementById("settings-language-label")!.textContent).toBe("Ngôn ngữ");
  const { setLocalePref } = await import("@web/i18n.ts");
  setLocalePref("system"); await settle();
  expect(document.getElementById("settings-language-label")!.textContent).toBe("Language");
});

it("renders Vietnamese: group list, daemon rows with their hints, and select labels", async () => {
  const { setLocalePref } = await import("@web/i18n.ts");
  setLocalePref("vi"); await settle();
  try {
    const { q, pick } = await render();
    expect(q("settings-groups")!.textContent).toContain("Giao diện");
    await pick("orchestration");
    expect(document.querySelector('label[for="settings-orchestration-workerCap"]')?.textContent).toBe("Số worker tối đa mỗi cây");
    expect(q("settings-orchestration-enabled")?.getAttribute("aria-label")).toBe("Bật điều phối");
    expect(document.getElementById("settings-orchestration-enabled-hint")?.textContent).toContain("Mọi phiên có thể khởi động");
    await pick("general");
    expect(q("settings-dialog")!.textContent).toContain("Chỉ tín hiệu");
    expect(q("settings-send-mode")!.textContent).toContain("Điều hướng lượt");
  } finally {
    setLocalePref("system"); await settle();
  }
});

it("Shake to locate is a switch in Tabs, on by default, saved per browser (GH-517)", async () => {
  localStorage.removeItem("claude-ui.shakeLocate");
  const { q, pick } = await render();
  await pick("layout");
  expect(q("settings-tabs-shake")!.getAttribute("aria-checked")).toBe("true");
  q("settings-tabs-shake")!.click(); await settle();
  expect(q("settings-tabs-shake")!.getAttribute("aria-checked")).toBe("false");
  expect(localStorage.getItem("claude-ui.shakeLocate")).toBe("0");
  localStorage.removeItem("claude-ui.shakeLocate");
});

it("phones show no Shake to locate row (GH-517)", async () => {
  const mm = window.matchMedia;
  window.matchMedia = ((m: string) => ({ matches: m.includes("40rem"), media: m, addEventListener() {}, removeEventListener() {} })) as never;
  try {
    const { q, pick } = await render();
    await pick("layout");
    expect(q("settings-tabs-shake")).toBeNull();
    expect(q("settings-tabs-compact")).not.toBeNull();
  } finally {
    window.matchMedia = mm;
  }
});

it("Sides group: an SSH host row has the pencil and shows its custom name (GH-515)", async () => {
  const { q, pick } = await render({ sides: [LOCAL, { id: "ssh:box", label: "SSH: box", state: "off" }] });
  await pick("sides");
  expect(q("settings-side-ssh:box")?.textContent).toContain("SSH: box");
  expect(q("settings-side-ssh:box")?.querySelector("button[aria-label*='box']")).not.toBeNull();
  expect(q("settings-side-start-ssh:box")?.getAttribute("aria-checked")).toBe("false");
});

it("Launcher group lists the start options, the intro and the URL of the saved port (GH-553)", async () => {
  const { q, pick } = await render({ daemon: { host: "box", shortcut: { installed: false } } });
  await pick("launcher");
  for (const k of ["port", "roots", "lan", "allowBypass", "tailscale", "open", "updateCheck", "osNotify"]) expect(q(`settings-launcher-${k}`), k).not.toBeNull();
  expect(q("settings-launcher-intro")?.textContent).toContain("next start");
  expect(q("settings-launcher-url")?.textContent).toBe("From the next start: http://127.0.0.1:4280/");
  expect(q("settings-launcher-shortcut")?.getAttribute("aria-checked")).toBe("false");
});

it("the Launcher shortcut switch sends launcher.shortcut and shows the reply (GH-553)", async () => {
  const { q, pick, calls } = await render({ daemon: { host: "box", shortcut: { installed: false } } });
  await pick("launcher");
  q("settings-launcher-shortcut")!.click(); await settle();
  expect(calls).toContainEqual({ type: "launcher.shortcut", on: true });
  expect(q("settings-launcher-shortcut")?.getAttribute("aria-checked")).toBe("true");
});

it("no shortcut row without daemon.shortcut; the options still show (GH-553)", async () => {
  const { q, pick } = await render();
  await pick("launcher");
  expect(q("settings-launcher-shortcut")).toBeNull();
  expect(q("settings-launcher-port")).not.toBeNull();
});

const startCommand = async (q: (id: string) => HTMLElement | null, v: string) => {
  const input = q("settings-launcher-command") as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, v);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return input;
};

it("Start command: under the shortcut switch, off or on; saves the trimmed value on Enter; a refusal stays in the row; a two-line paste is refused (GH-1355)", async () => {
  for (const installed of [false, true]) {
    const { q, pick, calls } = await render({ daemon: { host: "box", shortcut: { installed } } });
    await pick("launcher");
    const input = q("settings-launcher-command") as HTMLInputElement;
    expect(q("settings-launcher-shortcut")!.parentElement!.nextElementSibling!.contains(input)).toBe(true);
    expect(input.placeholder).toBe("claude-ui");
    await startCommand(q, "  npx claude-code-ui  ");
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))); input.dispatchEvent(new FocusEvent("blur")); await settle();
    expect(calls).toContainEqual({ type: "settings.set", patch: { launcher: { command: "npx claude-code-ui" } } });
    const paste = async (text: string) => {
      const e = new Event("paste", { bubbles: true, cancelable: true }) as Event & { clipboardData: { getData(): string } };
      e.clipboardData = { getData: () => text };
      await act(async () => void input.dispatchEvent(e));
      return e.defaultPrevented;
    };
    const sent = calls.length;
    expect(await paste("npx claude-code-ui\n")).toBe(false);
    expect(await paste("a\nrm b")).toBe(true);
    expect(q("settings-launcher-command-error")?.textContent).toContain("one line");
    expect(calls).toHaveLength(sent);
    document.body.innerHTML = "";
    act(() => root?.unmount());
    root = undefined;
  }
});

it("Start command: a bad_settings refusal keeps the typed text and shows the message in the row (GH-1355)", async () => {
  const { q, pick, refuse } = await render({ daemon: { host: "box", shortcut: { installed: false } } });
  await pick("launcher");
  refuse("Start command must be one line of at most 500 characters", "bad_settings");
  const input = await startCommand(q, "too long");
  input.dispatchEvent(new FocusEvent("blur")); await settle();
  expect(q("settings-launcher-command-error")?.textContent).toContain("at most 500");
  expect(input.value).toBe("too long");
  expect(input.getAttribute("aria-invalid")).toBe("true");
});

it("no Start command row without daemon.shortcut (GH-1355)", async () => {
  const { q, pick } = await render();
  await pick("launcher");
  expect(q("settings-launcher-command")).toBeNull();
});

it("a port change shows the new URL (GH-553)", async () => {
  const { q, pick } = await render();
  await pick("launcher");
  const input = q("settings-launcher-port") as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "4999");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  input.dispatchEvent(new FocusEvent("blur")); await settle();
  expect(q("settings-launcher-url")?.textContent).toBe("From the next start: http://127.0.0.1:4999/");
});

const typeText = async (el: HTMLTextAreaElement, v: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  el.dispatchEvent(new FocusEvent("blur")); await settle();
};

it("Settings names the project and opens its Project settings; without a project there is no link", async () => {
  const none = await render();
  expect(none.q("settings-project-settings")).toBeNull();
  root?.unmount(); await settle();
  document.body.innerHTML = "";
  const { q, onProjectSettings } = await render({ project: { cwd: "/p/app", name: "app" } });
  expect(collapse(q("settings-project-settings")!.textContent)).toBe("Project settings for app…");
  q("settings-project-settings")!.click(); await settle();
  expect(onProjectSettings).toHaveBeenCalledTimes(1);
});

it("Settings › Git: the global commit message instruction shows the built-in one as placeholder and saves on blur", async () => {
  const { q, pick, calls } = await render();
  await pick("files");
  const ta = q("settings-git-commitMessageInstruction-input") as HTMLTextAreaElement;
  expect(ta.placeholder).toContain("conventional commit message");
  expect(q("settings-git-projectInstruction")).toBeNull();
  await typeText(ta, "  Short subject only.  ");
  expect(calls.filter((c) => c.type === "settings.set").at(-1)).toEqual({ type: "settings.set", patch: { git: { commitMessageInstruction: "Short subject only." } } });
  expect((q("settings-git-commitMessageInstruction-input") as HTMLTextAreaElement).value).toBe("Short subject only.");
});

it("Settings › Git: the project row saves the map with the key; blank removes the key and keeps the others", async () => {
  const { q, pick, calls } = await render({ project: { cwd: "/p/app", name: "app" } });
  await pick("files");
  const id = "settings-git-projectInstruction";
  expect(q(id)?.textContent).toContain("Commit message instruction for app");
  await typeText(q(`${id}-input`) as HTMLTextAreaElement, "Use Vietnamese.");
  const sets = () => calls.filter((c) => c.type === "settings.set");
  expect(sets().at(-1)).toEqual({ type: "settings.set", patch: { git: { commitMessageInstructions: { "/p/app": "Use Vietnamese." } } } });
  await typeText(q(`${id}-input`) as HTMLTextAreaElement, "   ");
  expect(sets().at(-1)).toEqual({ type: "settings.set", patch: { git: { commitMessageInstructions: {} } } });
});

it("Claude account (GH-615): add clears the token field and lists the account with Token set, never a token; Remove deletes it", async () => {
  const { q, pick, calls } = await render();
  await pick("engines");
  const type = async (id: string, v: string) => {
    const input = q(id) as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, v);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  expect((q("settings-account-token") as HTMLInputElement).type).toBe("password");
  await type("settings-account-name", "Work");
  await type("settings-account-token", "sk-ant-oat01-TESTSECRET");
  q("settings-account-add")!.click(); await settle();
  expect(calls.find((c) => c.type === "claude.account.add")).toEqual({ type: "claude.account.add", name: "Work", token: "sk-ant-oat01-TESTSECRET" });
  expect((q("settings-account-token") as HTMLInputElement).value).toBe("");
  expect(q("settings-account-token-set")!.textContent).toBe("Token set");
  expect(q("settings-account")!.textContent).not.toContain("TESTSECRET");
  q("settings-account-remove")!.click(); await settle();
  expect(calls.find((c) => c.type === "claude.account.remove")).toEqual({ type: "claude.account.remove", id: "a1" });
  expect(q("settings-account-token-set")).toBeNull();
});

it("Settings › OpenCode: the daemon judges the path (a Windows-style path is sent) and its refusal shows once under the field; empty and absolute paths are saved; status and Check again", async () => {
  const { q, calls, pick, refuse } = await render();
  await pick("engines");
  expect(q("settings-opencode-status")?.textContent).toBe("OpenCode 1.18.34 · running");
  expect(q("settings-opencode-path")!.closest("label")?.textContent).toContain("OpenCode binary path");
  const input = q("settings-opencode-path") as HTMLInputElement;
  const type = async (v: string) => {
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, v);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    input.blur(); await settle();
  };
  const sets = () => calls.filter((c) => c.type === "settings.set");
  const refusal = "OpenCode path must be an absolute path to an existing file";
  refuse(refusal);
  await type("C:/tools/opencode.exe");
  expect(sets().at(-1)).toEqual({ type: "settings.set", patch: { opencode: { path: "C:/tools/opencode.exe" } } });
  expect(q("settings-opencode-path-error")?.textContent).toBe(refusal);
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(input.value).toBe("C:/tools/opencode.exe");
  expect(document.body.textContent!.split(refusal)).toHaveLength(2);
  refuse("");
  await type("/opt/opencode");
  expect(q("settings-opencode-path-error")).toBeNull();
  expect(sets().at(-1)).toEqual({ type: "settings.set", patch: { opencode: { path: "/opt/opencode" } } });
  const asked = () => calls.filter((c) => c.type === "opencode.status").length;
  const before = asked();
  q("settings-opencode-check")!.click(); await settle();
  expect(asked()).toBe(before + 1);
  q("settings-opencode-restart")!.click(); await settle();
  expect(calls.filter((c) => c.type === "opencode.restart")).toHaveLength(1);
  expect(asked()).toBe(before + 2);
  await type("");
  expect(q("settings-opencode-path-error")).toBeNull();
  expect(sets().at(-1)).toEqual({ type: "settings.set", patch: { opencode: { path: "" } } });
});

it("Settings › OpenCode: the Auto mode classifier model is saved on blur and the daemon's refusal shows under the field (GH-1195)", async () => {
  const { q, calls, pick, refuse } = await render();
  await pick("engines");
  expect(q("settings-opencode-auto-model")!.closest("label")?.textContent).toContain("Auto mode classifier model");
  const input = q("settings-opencode-auto-model") as HTMLInputElement;
  const type = async (v: string) => {
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, v);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    input.blur(); await settle();
  };
  refuse("Auto mode classifier model must be empty or provider/model of at most 200 characters");
  await type("nope");
  expect(calls.filter((c) => c.type === "settings.set").at(-1)).toEqual({ type: "settings.set", patch: { opencode: { autoModel: "nope" } } });
  expect(q("settings-opencode-auto-model-error")?.textContent).toContain("must be empty or provider/model");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  refuse("");
  await type("deepseek/flash");
  expect(q("settings-opencode-auto-model-error")).toBeNull();
  expect(calls.filter((c) => c.type === "settings.set").at(-1)).toEqual({ type: "settings.set", patch: { opencode: { autoModel: "deepseek/flash" } } });
});

it("Open in app section (Files & Git) shows only when the daemon lists editors (GH-646)", async () => {
  const withEditors = await render({ daemon: { host: "box", editors: [] } as never });
  await withEditors.pick("files");
  expect(withEditors.q("settings-openapp")).not.toBeNull();
  root?.unmount(); await settle();
  document.body.innerHTML = "";
  const without = await render();
  await without.pick("files");
  expect(without.q("settings-openapp")).toBeNull();
});

it("opening Settings with a target group (saveGroup) lands on that group's settings below md; a plain open shows the list (GH-679)", async () => {
  saveGroup("opencode");
  const first = await render({ group: "opencode" });
  expect(first.q("settings-groups")!.className).toContain("max-md:hidden");
  expect(first.q("settings-panel")!.className).not.toContain("max-md:hidden");
  expect(first.q("settings-opencode")).not.toBeNull();
  root?.unmount(); await settle();
  document.body.innerHTML = "";
  // The target is used once: the next plain open (a stored group, no target) starts on the list again.
  const second = await render({ group: "opencode" });
  expect(second.q("settings-groups")!.className).not.toContain("max-md:hidden");
  expect(second.q("settings-panel")!.className).toContain("max-md:hidden");
});

const OVERRIDES = { local: { "/p/app": { mode: "plan", inlineTask: { model: "sonnet" }, history: { enabled: false }, commitMessage: { model: "opus" }, account: "", jira: { url: "https://acme.example.com", jql: "project = A" } } }, "ssh:box": { "/p/app": { mode: "auto", account: "x" } } } as Settings["projects"]["overrides"];

it("Settings marks each global row the shown Project overrides, with a button that opens its Project settings", async () => {
  const { q, pick, onProjectSettings } = await render({ project: { cwd: "/p/app", name: "app" }, overrides: OVERRIDES });
  await pick("sessions");
  expect(q("settings-sessions-defaultMode-overridden")?.textContent).toContain("Overridden in this project");
  expect(q("settings-sessions-defaultMode")!.getAttribute("aria-describedby")).toContain("settings-sessions-defaultMode-overridden-text");
  await pick("sessions");
  expect(q("settings-inlineTask-model-overridden")).not.toBeNull();
  expect(q("settings-inlineTask-openCodeModel-overridden")).toBeNull();
  await pick("files");
  expect(q("settings-history-enabled-overridden")).not.toBeNull();
  expect(q("settings-git-commitMessageModel-overridden")).not.toBeNull();
  expect(q("settings-git-commitMessageEngine-overridden")).toBeNull();
  q("settings-history-enabled-overridden-open")!.click(); await settle();
  expect(onProjectSettings).toHaveBeenCalledTimes(1);
});

it("Settings marks the Claude account group and names the overridden Jira fields", async () => {
  const { q, pick } = await render({ project: { cwd: "/p/app", name: "app" }, overrides: OVERRIDES });
  await pick("engines");
  expect(q("settings-account-overridden")).not.toBeNull();
  await pick("jira");
  expect(q("settings-jira-overridden")?.textContent).toContain("Jira URL, Ticket filter (JQL)");
  expect(q("settings-jira-overridden")?.textContent).not.toContain("Email");
});

it("Settings shows no marker without a shown Project or for a Project with no override; a Side Project reads its Side's entry only", async () => {
  const none = await render({ overrides: OVERRIDES });
  await none.pick("sessions");
  expect(none.q("settings-sessions-defaultMode-overridden")).toBeNull();
  root?.unmount(); await settle();
  document.body.innerHTML = "";
  const other = await render({ project: { cwd: "/p/other", name: "other" }, overrides: OVERRIDES });
  await other.pick("files");
  expect(other.q("settings-history-enabled-overridden")).toBeNull();
  root?.unmount(); await settle();
  document.body.innerHTML = "";
  const side = await render({ project: { cwd: "/p/app", name: "app", side: "ssh:box" }, overrides: OVERRIDES });
  await side.pick("sessions");
  expect(side.q("settings-sessions-defaultMode-overridden")).not.toBeNull();
  await side.pick("files");
  expect(side.q("settings-history-enabled-overridden")).toBeNull();
  await side.pick("engines");
  expect(side.q("settings-account-overridden")).toBeNull();
});
