// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Settings, SideInfo } from "@claude-ui/protocol";
import type { Request } from "@web/client.ts";
import { setLabels } from "@web/labels.ts";
import SettingsDialog from "./settings-dialog.svelte";
import { openSelect, pickItem } from "./settings-test-utils.svelte";

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

const SETTINGS = { orchestration: { enabled: false, workerCap: 4, workerMode: "coordinator", workerNotifications: true, closeFinished: true }, sessions: { defaultMode: "auto", engine: "claude" }, opencode: { path: "", autoModel: "", autoAllow: [], autoBlock: [], autoEnvironment: [], autoReplaceDefaults: false, autoSkipPermissions: [], autoOnlyPermissions: [], autoUnsure: "ask", autoModeLog: true, autoModeLogMaxMB: 20 }, codex: { path: "", enabled: false }, usageLimit: { autoContinue: true }, focus: { nextForYou: false }, notifications: { desktop: true }, power: { keepAwake: false }, performance: { monitor: true }, chrome: { enabled: false }, chat: { visualize: true }, terminalAccess: { enabled: true }, inlineTask: { enabled: true, model: "haiku", openCodeModel: "" }, fork: { enabled: true }, claude: { account: "" }, history: { enabled: true, exclude: [] }, jira: { url: "", email: "", template: "{type}/{key}-{summary}", jql: "" }, git: { autoRepositoryDetection: true, repositoryScanIgnoredFolders: [], scanRepositories: [], ignoredRepositories: [], detectSubmodules: true, ignoreSubmodules: false, commitMessageInstruction: "", commitMessageInstructions: {}, commitMessageWarm: false, commitMessageEngine: "claude", commitMessageModel: "haiku", commitMessageOpenCodeModel: "" }, launcher: { port: 4280, roots: [], tailscale: false, lan: false, allowBypass: false, updateCheck: true, osNotify: true, open: true }, labels: { projects: {}, sides: {} }, projects: { overrides: {} }, editor: { command: "", name: "" }, back: { marks: {} }, discussion: { byOwner: {} }, app: { icon: "", name: "" } } as unknown as Settings;

type Extra = { project?: { cwd: string; name: string; side?: string }; sides?: SideInfo[]; sideEngines?: object; codexAccounts?: object; /** The daemon is an older one: it knows no Codex of a Side. */ olderDaemon?: true; overrides?: Settings["projects"]["overrides"]; onProjectSettings?: () => void; /** Answers a request instead of the daemon of this file. */ answer?: (m: Request) => unknown; codex?: object; git?: object; codexForced?: true };
async function render({ project, overrides, onProjectSettings, answer, codex, git, codexForced, sides, sideEngines, codexAccounts, olderDaemon }: Extra = {}) {
  localStorage.removeItem("claude-ui.settingsGroup");
  let settings = { ...SETTINGS, projects: { overrides: overrides ?? {} }, ...(codex && { codex }), ...(git && { git: { ...SETTINGS.git, ...git } }) } as Settings;
  const calls: Request[] = [];
  const request = vi.fn(async (msg: Request) => {
    calls.push(msg);
    const own = await answer?.(msg);
    if (own) return own;
    if (msg.type === "settings.set") {
      const patch = msg.patch as Record<string, object>;
      settings = Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, patch[k] ? { ...(v as object), ...patch[k] } : v])) as unknown as Settings;
    }
    if (msg.type === "perf.report") return { daemon: { pid: 1, since: 0, monitor: true, eld: { resolutionMs: 50 }, elu: 0, handlers: {}, spans: {}, children: {}, memory: [], worst: [], cost: { ownMs: 0, wallMs: 0 } } };
    return { settings, daemon: { host: "box", codexForced, ...(!olderDaemon && { codexSides: true }) }, claudeAccounts: [] };
  });
  const props = $state({ open: true, changed: 0, request: request as never, onClose: () => {}, project, onProjectSettings, sides, sideEngines: sideEngines as never, codexAccounts: codexAccounts as never });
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
    app = mount(SettingsDialog, { target: document.body, props: { get open() { return all.open as boolean; }, get changed() { return all.changed as number; }, get codexAccounts() { return all.codexAccounts as undefined; }, request: request as never, onClose: () => {} } });
    await vi.waitFor(() => expect(calls).toBe(1));
    flushSync();
    document.querySelector<HTMLElement>('[data-testid="settings-group-engines"]')!.click();
    flushSync();
    const shown = () => !document.querySelector('[data-testid="settings-panel"]')!.classList.contains("max-md:hidden");
    expect(shown()).toBe(true);
    all = { ...all, codexAccounts: { local: { account: { state: "signedOut" } } } };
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

  const codexCalls = (calls: Request[]) => calls.filter((c) => c.type.startsWith("codex.")).map((c) => c.type);
  const status = (m: Request) => (m.type === "codex.status" ? { state: "stopped", version: "9.9.9" } : m.type === "codex.account" ? { account: { state: "unknown" } } : undefined);

  it("Codex is one switch, off, and asks the daemon for nothing; on, its path, status and limits show", async () => {
    const { q, pick, calls } = await render({ answer: status });
    pick("engines");
    expect(q("settings-codex")!.querySelector("h3")!.textContent).toBe("Codex (experimental)");
    expect(q("settings-codex-enabled")!.getAttribute("aria-checked")).toBe("false");
    for (const id of ["path", "status", "notes", "forced"]) expect(q(`settings-codex-${id}`), id).toBeNull();
    expect(codexCalls(calls)).toEqual([]);
    q("settings-codex-enabled")!.click();
    await vi.waitFor(() => expect(q("settings-codex-status")?.textContent).toContain("9.9.9"));
    expect(sets(calls)).toEqual([{ codex: { enabled: true } }]);
    expect(q("settings-codex-enabled")!.getAttribute("aria-checked")).toBe("true");
    for (const id of ["path", "notes"]) expect(q(`settings-codex-${id}`), id).not.toBeNull();
  });

  it("the Codex switch that the daemon refuses stays on and says why in its row", async () => {
    const busy = "A Codex session is running. Stop it first.";
    const { q, pick } = await render({ codex: { path: "", enabled: true }, answer: (m) => (m.type === "settings.set" ? Promise.reject(new Error(busy)) : status(m)) });
    pick("engines");
    q("settings-codex-enabled")!.click();
    await vi.waitFor(() => expect(q("settings-codex-refused")?.textContent).toBe(busy));
    expect(q("settings-codex-enabled")!.getAttribute("aria-checked")).toBe("true");
    expect(q("banner-error")).toBeNull();
  });

  it("the Codex switch is on and cannot be moved while the daemon's environment turns Codex on", async () => {
    const { q, pick, calls } = await render({ codexForced: true, answer: status });
    pick("engines");
    const row = q("settings-codex-enabled")!;
    expect(row.getAttribute("aria-checked")).toBe("true");
    expect(q("settings-codex-forced")!.textContent).toContain("CLAUDE_UI_EXPERIMENTAL_CODEX");
    row.click();
    flushSync();
    expect(sets(calls)).toEqual([]);
  });

  it("Codex writes commit messages only while it is on: the choice and its model show then, a stored choice warns while it is off", async () => {
    const on = await render({ codex: { path: "", enabled: true }, answer: status });
    on.pick("files");
    await openSelect(on.q("settings-git-commitMessageEngine")!);
    await pickItem(on.q("settings-git-commitMessageEngine-codex")!);
    await vi.waitFor(() => expect(sets(on.calls)).toEqual([{ git: { commitMessageEngine: "codex" } }]));
    await vi.waitFor(() => expect(document.getElementById("settings-git-commitMessageWarm-hint")?.textContent).toContain("The engine is Codex"));
    expect(on.q("settings-git-codexOff")).toBeNull();
    const model = on.q("settings-git-commitMessageCodexModel") as HTMLInputElement;
    type(model, "gpt-x");
    blur(model);
    await vi.waitFor(() => expect(sets(on.calls).at(-1)).toEqual({ git: { commitMessageCodexModel: "gpt-x" } }));
    unmount(app!);
    const off = await render({ codex: { path: "", enabled: false }, git: { commitMessageEngine: "codex" }, answer: status });
    off.pick("files");
    expect(off.q("settings-git-commitMessageEngine")!.textContent).toContain("Codex");
    expect(off.q("settings-git-codexOff")!.textContent).toContain("Codex is off");
    expect(off.q("settings-git-commitMessageCodexModel")).toBeNull();
    await openSelect(off.q("settings-git-commitMessageEngine")!);
    expect(off.q("settings-git-commitMessageEngine-claude")).not.toBeNull();
    expect(off.q("settings-git-commitMessageEngine-codex")).toBeNull();
  });

  describe("Codex of the Sides", () => {
    const side = (id: string, state = "ready") => ({ id, label: id === "local" ? "Linux" : id.replace(":", " "), state }) as SideInfo;
    const sides = [side("local"), side("docker:a"), side("docker:old"), side("docker:off", "off")];
    const sideEngines = { "docker:a": [{ engine: "claude" }, { engine: "codex" }], "docker:old": [{ engine: "claude" }], "docker:off": [{ engine: "codex" }] };
    const machine = (m: Request) => (m.type === "codex.status" ? (m.side ? { state: "running", version: "2.2.2" } : { state: "stopped", version: "1.1.1" }) : m.type === "codex.account" ? { account: { state: m.side ? "signedOut" : "stopped" } } : m.type === "codex.login" ? { account: { state: "apiKey" } } : undefined);
    const choose = async (q: (id: string) => HTMLElement | null, id: string) => {
      await openSelect(q("settings-codex-where")!);
      await pickItem(q(`settings-codex-where-${id}`)!);
    };

    it("one machine is shown at a time, with its own program and login; a key goes to that machine only and is not left for another", async () => {
      const { q, pick, calls } = await render({ codex: { path: "", enabled: true }, sides, sideEngines, answer: machine });
      pick("engines");
      await vi.waitFor(() => expect(q("settings-codex-status")!.textContent).toContain("1.1.1"));
      expect(calls.filter((c) => c.type.startsWith("codex.") && c.side)).toEqual([]);
      expect(q("settings-codex-without")!.textContent).toContain("docker old");
      expect(q("settings-codex-without")!.textContent).not.toContain("docker a");

      await choose(q, "docker:a");
      expect(q("settings-codex-where-docker:off"), "not connected").toBeNull();
      await vi.waitFor(() => expect(q("settings-codex-account-state")?.textContent).toBe("Not signed in"));
      expect(q("settings-codex-status")!.textContent).toContain("2.2.2");
      expect(q("settings-codex-path"), "the path is of this computer").toBeNull();
      const methods = [...document.querySelectorAll('[data-testid="settings-codex-method"]')].map((m) => m.getAttribute("value"));
      expect(methods, "no page that calls back to this computer").toEqual(["device", "apiKey"]);
      const key = () => q("settings-codex-key") as HTMLInputElement;
      const byKey = () => (document.querySelector<HTMLElement>('[data-testid="settings-codex-method"][value="apiKey"]')!.click(), flushSync());
      byKey();
      type(key(), "sk-test-1234567890");
      await choose(q, "local");
      await choose(q, "docker:a");
      await vi.waitFor(() => expect(q("settings-codex-login")).not.toBeNull());
      byKey();
      expect(key().value).toBe("");
      type(key(), "sk-test-1234567890");
      q("settings-codex-login")!.click();
      await vi.waitFor(() => expect(q("settings-codex-account-state")!.textContent).toBe("Signed in with an API key"));
      expect(calls.filter((c) => c.type === "codex.login")).toEqual([{ type: "codex.login", method: "apiKey", key: "sk-test-1234567890", side: "docker:a" }]);
    });

    it("opens on the machine of the shown project; a push of another machine changes nothing there", async () => {
      const { q, pick, props } = await render({ codex: { path: "", enabled: true }, sides, sideEngines, project: { cwd: "/p", name: "p", side: "docker:a" }, answer: machine });
      pick("engines");
      await vi.waitFor(() => expect(q("settings-codex-account-state")?.textContent).toBe("Not signed in"));
      const alice = { account: { state: "chatgpt", email: "alice@example.com" } };
      props.codexAccounts = { local: alice } as never;
      flushSync();
      expect(q("settings-codex-account-state")!.textContent).toBe("Not signed in");
      props.codexAccounts = { local: alice, "docker:a": alice } as never;
      flushSync();
      expect(q("settings-codex-account-state")!.textContent).toContain("alice@example.com");
    });

    it("off here: a Side whose own Codex is on can still sign in; nothing is asked of this computer", async () => {
      const { q, pick, calls } = await render({ sides, sideEngines, answer: machine });
      pick("engines");
      await vi.waitFor(() => expect(q("settings-codex-status")?.textContent).toContain("2.2.2"));
      expect(q("settings-codex-where")!.textContent).toContain("docker a");
      expect(calls.filter((c) => c.type.startsWith("codex.") && !c.side)).toEqual([]);
    });

    it("a Side without the program says where it is missing", async () => {
      const { q, pick } = await render({ sides, sideEngines, answer: (m) => (m.type === "codex.status" ? { state: "missing", message: "x" } : undefined) });
      pick("engines");
      await vi.waitFor(() => expect(q("settings-codex-status")?.textContent).toBe("Codex is not installed on docker a, or not on its PATH."));
      expect(q("settings-codex-account")).toBeNull();
    });

    it("a Side that drops during a sign-in stays chosen, without controls; its code is back with it, and nothing goes to this computer", async () => {
      const { q, pick, calls, props } = await render({
        codex: { path: "", enabled: true }, sides: [side("local"), side("docker:a")], sideEngines, project: { cwd: "/p", name: "p", side: "docker:a" },
        answer: (m) => (m.type === "codex.login" ? { loginId: "l1", url: "https://auth.example.com/x", code: "SIDE-7431" } : m.type === "codex.account" && m.side ? { account: { state: "signedOut" }, login: { id: "l1" } } : machine(m)),
      });
      pick("engines");
      await vi.waitFor(() => expect(q("settings-codex-login")).not.toBeNull());
      q("settings-codex-login")!.click();
      await vi.waitFor(() => expect(q("settings-codex-code")?.textContent).toContain("SIDE-7431"));
      props.sides = [side("local"), side("docker:a", "reconnecting")] as never;
      props.sideEngines = {} as never;
      flushSync();
      expect(q("settings-codex-where")!.textContent).toContain("docker a");
      expect(q("settings-codex-away")!.textContent).toContain("docker a is not connected");
      expect(q("settings-codex-code")!.closest("[hidden]")).not.toBeNull();
      expect(q("settings-codex-path"), "of this computer").toBeNull();
      // Also when the list has lost the Side.
      props.sides = [side("local")] as never;
      flushSync();
      expect(q("settings-codex-away")!.textContent).toContain("docker a is not connected");
      props.sides = [side("local"), side("docker:a")] as never;
      props.sideEngines = sideEngines as never;
      flushSync();
      expect(q("settings-codex-away")).toBeNull();
      expect(q("settings-codex-code")!.closest("[hidden]")).toBeNull();
      expect(q("settings-codex-code")!.textContent).toContain("SIDE-7431");
      expect(calls.filter((c) => c.type.startsWith("codex.") && !c.side)).toEqual([]);
    });

    it("two Sides with one name show their own labels too; a wrong path of the Side itself is named", async () => {
      setLabels({ projects: {}, sides: { "docker:a": { name: "box" }, "ssh:b": { name: "box" } } });
      try {
        const { q, pick } = await render({
          codex: { path: "", enabled: true }, sides: [side("local"), side("docker:a"), side("ssh:b")], sideEngines: { ...sideEngines, "ssh:b": sideEngines["docker:a"] }, project: { cwd: "/p", name: "p", side: "docker:a" },
          answer: (m) => (m.type === "codex.status" ? { state: "missing", path: "/x/codex", message: "No Codex binary at /x/codex." } : undefined),
        });
        pick("engines");
        await vi.waitFor(() => expect(q("settings-codex-status")?.textContent).toBe("No Codex binary at /x/codex."));
        await openSelect(q("settings-codex-where")!);
        expect(["docker:a", "ssh:b", "local"].map((id) => q(`settings-codex-where-${id}`)!.textContent!.trim())).toEqual(["box (docker a)", "box (ssh b)", "Linux"]);
      } finally {
        setLabels({ projects: {}, sides: {} });
      }
    });

    it("an older daemon, which would take a request for a Side as its own, gets none", async () => {
      const { q, pick, calls } = await render({ codex: { path: "", enabled: true }, sides, sideEngines, project: { cwd: "/p", name: "p", side: "docker:a" }, answer: machine, olderDaemon: true });
      pick("engines");
      await vi.waitFor(() => expect(q("settings-codex-status")?.textContent).toContain("1.1.1"));
      expect(q("settings-codex-where")).toBeNull();
      expect(calls.filter((c) => c.side)).toEqual([]);
    });
  });

  it("a daemon that has no Codex switch shows no Codex section", async () => {
    const { q, pick, calls } = await render({ codex: { path: "" } });
    pick("engines");
    expect(q("settings-openCodeAutoMode")).not.toBeNull();
    expect(q("settings-codex")).toBeNull();
    expect(codexCalls(calls)).toEqual([]);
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

  it("the Codex model of inline tasks shows while Codex is on, and saves its own patch", async () => {
    const off = await render();
    off.pick("sessions");
    expect(off.q("settings-inlineTask-codexModel")).toBeNull();
    unmount(app!);
    document.body.innerHTML = "";
    const { q, pick, calls } = await render({ codex: { path: "", enabled: true } });
    pick("sessions");
    const field = q("settings-inlineTask-codexModel") as HTMLInputElement;
    type(field, "mock-code");
    blur(field);
    await vi.waitFor(() => expect(sets(calls)).toEqual([{ inlineTask: { codexModel: "mock-code" } }]));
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
