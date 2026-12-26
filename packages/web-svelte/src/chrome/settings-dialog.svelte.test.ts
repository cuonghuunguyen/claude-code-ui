// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Settings } from "@claude-ui/protocol";
import type { Request } from "@web/client.ts";
import SettingsDialog from "./settings-dialog.svelte";

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

const SETTINGS = { orchestration: { enabled: false, workerCap: 4, workerMode: "coordinator", workerNotifications: true, closeFinished: true }, sessions: { defaultMode: "auto", engine: "claude" }, opencode: { path: "", autoModel: "", autoAllow: [], autoBlock: [], autoEnvironment: [], autoReplaceDefaults: false, autoSkipPermissions: [], autoOnlyPermissions: [], autoUnsure: "ask", autoModeLog: true, autoModeLogMaxMB: 20 }, codex: { path: "" }, usageLimit: { autoContinue: true }, focus: { nextForYou: false }, notifications: { desktop: true }, power: { keepAwake: false }, performance: { monitor: true }, chrome: { enabled: false }, chat: { visualize: true }, terminalAccess: { enabled: true }, inlineTask: { enabled: true, model: "haiku", openCodeModel: "" }, fork: { enabled: true }, claude: { account: "" }, history: { enabled: true, exclude: [] }, jira: { url: "", email: "", template: "{type}/{key}-{summary}", jql: "" }, git: { autoRepositoryDetection: true, repositoryScanIgnoredFolders: [], scanRepositories: [], ignoredRepositories: [], detectSubmodules: true, ignoreSubmodules: false, commitMessageInstruction: "", commitMessageInstructions: {}, commitMessageWarm: false, commitMessageEngine: "claude", commitMessageModel: "haiku", commitMessageOpenCodeModel: "" }, launcher: { port: 4280, roots: [], tailscale: false, lan: false, allowBypass: false, updateCheck: true, osNotify: true, open: true }, labels: { projects: {}, sides: {} }, projects: { overrides: {} }, editor: { command: "", name: "" }, back: { marks: {} }, discussion: { byOwner: {} }, app: { icon: "", name: "" } } as unknown as Settings;

type Extra = { project?: { cwd: string; name: string }; overrides?: Settings["projects"]["overrides"]; onProjectSettings?: () => void };
async function render({ project, overrides, onProjectSettings }: Extra = {}) {
  localStorage.removeItem("claude-ui.settingsGroup");
  let settings = { ...SETTINGS, projects: { overrides: overrides ?? {} } } as Settings;
  const calls: Request[] = [];
  const request = vi.fn(async (msg: Request) => {
    calls.push(msg);
    if (msg.type === "settings.set") {
      const patch = msg.patch as Record<string, object>;
      settings = Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, patch[k] ? { ...(v as object), ...patch[k] } : v])) as unknown as Settings;
    }
    if (msg.type === "perf.report") return { daemon: { pid: 1, since: 0, monitor: true, eld: { resolutionMs: 50 }, elu: 0, handlers: {}, spans: {}, children: {}, memory: [], worst: [], cost: { ownMs: 0, wallMs: 0 } } };
    return { settings, daemon: { host: "box" }, claudeAccounts: [] };
  });
  const props = $state({ open: true, changed: 0, request: request as never, onClose: () => {}, project, onProjectSettings });
  app = mount(SettingsDialog, { target: document.body, props });
  await vi.waitFor(() => expect(calls.some((c) => c.type === "settings.get")).toBe(true));
  await Promise.resolve();
  flushSync();
  const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const pick = (group: string) => (q(`settings-group-${group}`)!.click(), flushSync());
  return { q, pick, calls, props };
}
const type = (input: HTMLInputElement, v: string) => {
  input.value = v;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
};
const blur = (el: HTMLElement) => (el.dispatchEvent(new FocusEvent("focusout", { bubbles: true })), el.dispatchEvent(new FocusEvent("blur")), flushSync());
const sets = (calls: Request[]) => calls.filter((c) => c.type === "settings.set").map((c) => (c as { patch: unknown }).patch);

describe("Settings dialog", () => {
  it("lists the groups under category headings and shows one group at a time", async () => {
    const { q, pick } = await render();
    expect([...document.querySelectorAll("[role=tab]")].map((x) => x.textContent?.trim())).toEqual(["Appearance", "General", "Layout", "Sessions", "Orchestration", "Engines", "Jira", "Files & Git", "Sides", "Launcher", "Help & diagnostics"]);
    const heads = [...q("settings-groups")!.querySelectorAll('[data-testid^="settings-category-"]')];
    expect(heads.map((h) => h.textContent?.trim())).toEqual(["App", "Sessions", "Integrations", "System"]);
    expect(q("settings-category-sessions")!.nextElementSibling).toBe(q("settings-group-sessions"));
    expect(q("settings-appearance")).not.toBeNull();
    pick("orchestration");
    expect(q("settings-appearance")).toBeNull();
    expect(q("settings-orchestration")).not.toBeNull();
    expect(q("settings-group-orchestration")!.getAttribute("aria-selected")).toBe("true");
    expect(localStorage.getItem("claude-ui.settingsGroup")).toBe("orchestration");
  });

  it("below md: a change of another property keeps the opened group (its parent passes all of them as one object)", async () => {
    let calls = 0;
    const request = async (m: Request) => (m.type === "settings.get" && calls++, { settings: SETTINGS, daemon: { host: "box" } });
    let all = $state.raw<Record<string, unknown>>({ open: true, changed: 0, request, onClose: () => {} });
    app = mount(SettingsDialog, { target: document.body, props: { get open() { return all.open as boolean; }, get changed() { return all.changed as number; }, get codexAccount() { return all.codexAccount as undefined; }, request: request as never, onClose: () => {} } });
    await vi.waitFor(() => expect(calls).toBe(1));
    flushSync();
    document.querySelector<HTMLElement>('[data-testid="settings-group-engines"]')!.click();
    flushSync();
    const shown = () => !document.querySelector('[data-testid="settings-panel"]')!.classList.contains("max-md:hidden");
    expect(shown()).toBe(true);
    all = { ...all, codexAccount: { account: { state: "signedOut" } } };
    flushSync();
    expect(shown()).toBe(true);
    expect(calls).toBe(1);
  });

  it("arrow keys move through the groups (roving tabindex), Home and End jump", async () => {
    const { q } = await render();
    const key = (k: string) => (document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })), flushSync());
    q("settings-group-appearance")!.focus();
    key("ArrowDown");
    expect(document.activeElement).toBe(q("settings-group-general"));
    key("ArrowDown");
    key("ArrowDown");
    expect(document.activeElement).toBe(q("settings-group-sessions"));
    expect(q("settings-group-appearance")!.getAttribute("tabindex")).toBe("-1");
    expect(q("settings-group-sessions")!.getAttribute("tabindex")).toBe("0");
    key("End");
    expect(document.activeElement).toBe(q("settings-group-help"));
    key("ArrowDown");
    expect(document.activeElement).toBe(q("settings-group-appearance"));
    key("ArrowUp");
    expect(document.activeElement).toBe(q("settings-group-help"));
  });

  it("an Orchestration switch saves its own patch; an out-of-range cap shows the daemon's error in a banner", async () => {
    const { q, pick, calls, props } = await render();
    pick("orchestration");
    expect(q("settings-orchestration-enabled")!.getAttribute("aria-checked")).toBe("false");
    q("settings-orchestration-enabled")!.click();
    await vi.waitFor(() => expect(sets(calls)).toEqual([{ orchestration: { enabled: true } }]));
    props.request = (async (msg: Request) => {
      if (msg.type === "settings.set") throw new Error("Maximum workers per tree must be a whole number from 1 to 20");
      return { settings: SETTINGS, claudeAccounts: [] };
    }) as never;
    flushSync();
    const cap = q("settings-orchestration-workerCap") as HTMLInputElement;
    expect(cap.value).toBe("4");
    type(cap, "25");
    blur(cap);
    await vi.waitFor(() => expect(q("banner-error")?.textContent).toContain("Maximum workers per tree"));
  });

  it("Engines shows the OpenCode auto mode options; adding an allow rule saves it", async () => {
    const { q, pick, calls } = await render();
    pick("engines");
    expect(q("settings-openCodeAutoMode")).not.toBeNull();
    for (const key of ["autoUnsure", "autoAllow", "autoBlock", "autoEnvironment", "autoReplaceDefaults", "autoModeLog", "autoModeLogMaxMB"]) expect(q(`settings-opencode-${key}`), key).not.toBeNull();
    q("settings-opencode-autoAllow-add")!.click();
    flushSync();
    type(q("settings-opencode-autoAllow-input") as HTMLInputElement, "Run local migrations");
    q("settings-opencode-autoAllow-ok")!.click();
    await vi.waitFor(() => expect(sets(calls)).toEqual([{ opencode: { autoAllow: ["Run local migrations"] } }]));
  });

  it("two fields edited before the refetch of the first save both keep their edit", async () => {
    const { q, pick, calls, props } = await render();
    pick("sessions");
    const first = q("settings-inlineTask-model") as HTMLInputElement;
    const second = q("settings-inlineTask-openCodeModel") as HTMLInputElement;
    type(first, "sonnet");
    type(second, "p/m");
    blur(first);
    props.changed++; // settings_changed of the first save arrives: the dialog refetches
    await vi.waitFor(() => expect(calls.filter((c) => c.type === "settings.get").length).toBeGreaterThan(1));
    await Promise.resolve();
    flushSync();
    expect((q("settings-inlineTask-openCodeModel") as HTMLInputElement).value).toBe("p/m");
    blur(second);
    await vi.waitFor(() => expect(sets(calls)).toEqual([{ inlineTask: { model: "sonnet" } }, { inlineTask: { openCodeModel: "p/m" } }]));
  });

  it("Enter in a field commits it and is default-prevented, so it cannot activate the Back button the focus falls to on a phone", async () => {
    const { q, pick } = await render();
    pick("orchestration");
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    q("settings-orchestration-workerCap")!.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(q("settings-panel")!.className).not.toContain("max-md:hidden");
  });

  it("marks each global row the shown Project overrides, with a button that opens its Project settings", async () => {
    const onProjectSettings = vi.fn();
    const { q, pick } = await render({ project: { cwd: "/p/app", name: "app" }, overrides: { local: { "/p/app": { mode: "plan", history: { enabled: false } } } } as never, onProjectSettings });
    pick("sessions");
    expect(q("settings-sessions-defaultMode-overridden")?.textContent).toContain("Overridden in this project");
    expect(q("settings-sessions-defaultMode")!.getAttribute("aria-describedby")).toContain("settings-sessions-defaultMode-overridden-text");
    expect(q("settings-inlineTask-model-overridden")).toBeNull();
    pick("files");
    q("settings-history-enabled-overridden-open")!.click();
    expect(onProjectSettings).toHaveBeenCalledTimes(1);
  });
});
