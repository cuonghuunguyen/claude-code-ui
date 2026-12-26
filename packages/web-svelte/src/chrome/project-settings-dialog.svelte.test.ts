// @module-tag user-visible
import { flushSync } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { Engine, ModelInfo, ProjectOverrides, Settings } from "@claude-ui/protocol";
import type { Request } from "@web/client.ts";
import { jiraOf, jiraOriginOf } from "@web/project-settings.ts";
import ProjectSettingsDialog from "./project-settings-dialog.svelte";
import { openSelect, pickItem, q, render, settle, typeInto } from "./settings-test-utils.svelte";

let view: ReturnType<typeof render> | undefined;
afterEach(() => view?.unmount());

const MODELS: ModelInfo[] = [
  { value: "default", displayName: "Default (recommended)", description: "" },
  { value: "opus", displayName: "Opus", description: "" },
  { value: "deepseek/v4", displayName: "DeepSeek V4", description: "", group: "DeepSeek" },
];

async function setup({ side = "local", overrides = {}, refuse, tokens, hold, refuseWhen, projectPatch, engines = ["claude", "opencode"] }: { engines?: Engine[]; projectPatch?: boolean; side?: string; overrides?: Settings["projects"]["overrides"]; refuse?: string; tokens?: string[]; hold?: string; refuseWhen?: string } = {}) {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let saved = tokens;
  let settings = { jira: { url: "https://acme.atlassian.net", email: "ann@example.com", template: "{type}/{key}", jql: "" }, sessions: { defaultMode: "plan", engine: "claude" }, inlineTask: { model: "haiku", openCodeModel: "" }, history: { enabled: true, exclude: [] }, claude: { account: "" }, git: { commitMessageInstruction: "Global rule", commitMessageInstructions: { "/other": "Other rule" } }, labels: { projects: { "/other": { name: "Other" } }, sides: {} }, projects: { overrides } } as unknown as Settings;
  const calls: Request[] = [];
  const request = vi.fn(async (msg: Request) => {
    calls.push(msg);
    if (msg.type === hold) await held;
    if (msg.type === "settings.set") {
      if (refuse && (!refuseWhen || JSON.stringify(msg).includes(refuseWhen))) throw new Error(refuse);
      const patch = msg.patch as { projects?: Settings["projects"]; git?: Partial<Settings["git"]>; labels?: Partial<Settings["labels"]> };
      settings = { ...settings, ...(patch.projects && { projects: { overrides: patch.projects.overrides } }), ...(patch.git && { git: { ...settings.git, ...patch.git } }), ...(patch.labels && { labels: { ...settings.labels, ...patch.labels } }) };
    }
    if (msg.type === "settings.project") {
      if (refuse) throw new Error(refuse);
      const { side: sd, cwd: c, overrides: o } = msg as unknown as { side: string; cwd: string; overrides: ProjectOverrides | null };
      const { [c]: _, ...rest } = settings.projects.overrides[sd] ?? {};
      const side2 = o ? { ...rest, [c]: o } : rest;
      const { [sd]: __, ...others } = settings.projects.overrides;
      settings = { ...settings, projects: { overrides: { ...others, ...(Object.keys(side2).length && { [sd]: side2 }) } } };
    }
    if (msg.type === "jira.token") {
      if (refuse) throw new Error(refuse);
      const origin = jiraOriginOf(jiraOf(settings.projects.overrides, side, "/p", settings.jira).url);
      saved = msg.token === null ? saved?.filter((o) => o !== origin) : [...new Set([...(saved ?? []), origin])];
    }
    if (msg.type === "jira.test") return { user: "Dana Center" };
    return { settings, ...(projectPatch && { projectPatch: true }), daemon: { claudeEnvToken: false }, claudeAccounts: [{ id: "a1", name: "Work" }], ...(saved && { jiraTokens: saved }) };
  });
  const loadModels = vi.fn();
  view?.unmount();
  view = render(ProjectSettingsDialog, { open: true, cwd: "/p", name: "proj", side, engines, modelsOf: () => MODELS, loadModels, request, onClose: () => {} });
  await settle();
  const requests = (type: string) => calls.filter((c) => c.type === type);
  const patches = () => calls.filter((c) => c.type === "settings.set" && (c as { patch: { projects?: unknown } }).patch.projects).map((c) => (c as { patch: { projects: Settings["projects"] } }).patch.projects.overrides);
  const sets = () => calls.filter((c) => c.type === "settings.set").map((c) => (c as { patch: unknown }).patch);
  return { sets, q, patches, loadModels, requests, release: async () => (release(), await settle()) };
}
const click = async (el: HTMLElement | null | undefined) => {
  el!.click();
  await settle();
};
/** Opens the select of a row and picks one of its items. */
const choose = async (id: string, value: string) => {
  await openSelect(q(`${id}-select`)!);
  await pickItem(q(`${id}-${value}`)!);
};
const enter = async (id: string) => {
  q(id)!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await settle();
};
const GLOBAL_ORIGIN = "https://acme.atlassian.net";

it("an unset field shows Global (<value>) and no reset", async () => {
  const { q } = await setup();
  expect(q("project-mode-select")!.textContent).toContain("Global (Plan mode)");
  expect(q("project-engine-select")!.textContent).toContain("Global (Claude)");
  expect(q("project-history-select")!.textContent).toContain("Global (On)");
  expect(q("project-model-select")!.textContent).toContain("Global (Default)");
  expect(q("project-mode-status")!.textContent).toBe("Global");
  expect((q("project-mode-reset") as HTMLButtonElement).disabled).toBe(true);
});

it("setting a field saves the whole map, shows Project and a reset that unsets it", async () => {
  const { q, patches } = await setup();
  await choose("project-effort", "high");
  expect(patches()).toEqual([{ local: { "/p": { effort: "high", engine: "claude" } } }]);
  expect(q("project-effort-status")!.textContent).toBe("Project");
  expect(q("project-effort-select")!.textContent).toContain("High");
  await click(q("project-effort-reset"));
  expect(patches()[1]).toEqual({ local: { "/p": { engine: "claude" } } });
  expect(q("project-effort-status")!.textContent).toBe("Global");
});

it("a daemon with the per-Project patch gets only this Project's entry (null when it empties) and never the whole map", async () => {
  const { requests, sets } = await setup({ projectPatch: true, overrides: { local: { "/other": { mode: "auto" } }, "ssh:x": { "/p": { effort: "low" } } } });
  await choose("project-effort", "high");
  expect(requests("settings.project")[0]).toMatchObject({ side: "local", cwd: "/p", overrides: { effort: "high", engine: "claude" } });
  await click(q("project-effort-reset"));
  await click(q("project-engine-reset"));
  expect(requests("settings.project").at(-1)).toMatchObject({ side: "local", cwd: "/p", overrides: null });
  expect(sets()).toEqual([]);
});

it("each select field can be set: mode, model, history off, account", async () => {
  const { patches } = await setup();
  await choose("project-mode", "acceptEdits");
  await choose("project-model", "opus");
  await choose("project-history", "off");
  await choose("project-account", "a1");
  expect(patches().at(-1)).toEqual({ local: { "/p": { mode: "acceptEdits", model: "opus", engine: "claude", history: { enabled: false }, account: "a1" } } });
});

it("Assistant access: off by default, the switch saves full, switching off or reset unsets it", async () => {
  const { patches } = await setup({ overrides: { local: { "/p": { mode: "plan" } } } });
  const sw = () => q("project-assistant-access-switch")!;
  expect(sw().getAttribute("aria-checked")).toBe("false");
  expect(sw().textContent).toContain("No access");
  await click(sw());
  expect(patches().at(-1)).toEqual({ local: { "/p": { mode: "plan", assistantAccess: "full" } } });
  expect(sw().getAttribute("aria-checked")).toBe("true");
  expect(sw().textContent).toContain("Has access");
  await click(sw());
  expect(patches().at(-1)).toEqual({ local: { "/p": { mode: "plan" } } });
  await click(sw());
  await click(q("project-assistant-access-reset"));
  expect(patches().at(-1)).toEqual({ local: { "/p": { mode: "plan" } } });
});

it("Assistant access per engine: Claude is on by default, an OpenCode provider is added by its switch, the last one off removes the access", async () => {
  const { patches, q } = await setup({ overrides: { local: { "/p": { mode: "plan", assistantAccess: "full" } } } });
  expect(q("project-assistant-provider-claude")!.getAttribute("aria-checked")).toBe("true");
  expect(q("project-assistant-provider-opencode-deepseek")!.getAttribute("aria-checked")).toBe("false");
  await click(q("project-assistant-provider-opencode-deepseek"));
  expect(patches().at(-1)).toEqual({ local: { "/p": { mode: "plan", assistantAccess: "full", assistantProviders: ["claude", "opencode/deepseek"] } } });
  await click(q("project-assistant-provider-claude"));
  expect(patches().at(-1)).toEqual({ local: { "/p": { mode: "plan", assistantAccess: "full", assistantProviders: ["opencode/deepseek"] } } });
  await click(q("project-assistant-provider-opencode-deepseek"));
  expect(patches().at(-1)).toEqual({ local: { "/p": { mode: "plan" } } });
});

it("Assistant access: switching the access off drops the engines too, and no engines row shows without access", async () => {
  const { patches, q } = await setup({ overrides: { local: { "/p": { assistantAccess: "full", assistantProviders: ["opencode/deepseek"] } } } });
  await click(q("project-assistant-access-switch"));
  expect(patches().at(-1)).toEqual({});
  expect(q("project-assistant-providers")).toBeNull();
});

it("Assistant access: a Project on another Side has the switch and saves under that Side", async () => {
  const { patches } = await setup({ side: "wsl:Ubuntu" });
  expect(q("project-account")).toBeNull();
  await click(q("project-assistant-access-switch")!);
  expect(patches().at(-1)).toEqual({ "wsl:Ubuntu": { "/p": { assistantAccess: "full" } } });
});

it("changing the Engine clears the model and effort of the Project", async () => {
  const { patches } = await setup({ overrides: { local: { "/p": { model: "opus", effort: "high", mode: "plan" } } } });
  await choose("project-engine", "opencode");
  expect(patches()).toEqual([{ local: { "/p": { engine: "opencode", mode: "plan" } } }]);
});

it("commit message generator rows save under commitMessage and keep the other fields", async () => {
  const { patches } = await setup();
  await choose("project-commit-engine", "opencode");
  expect(patches()).toEqual([{ local: { "/p": { commitMessage: { engine: "opencode" } } } }]);
  typeInto(q<HTMLInputElement>("project-commit-opencode-input")!, "deepseek/flash-1");
  await enter("project-commit-opencode-input");
  expect(patches()[1]).toEqual({ local: { "/p": { commitMessage: { engine: "opencode", openCodeModel: "deepseek/flash-1" } } } });
});

it("Codex writes commit messages only where it is on; a stored choice stays visible, with a warning, while it is off", async () => {
  const on = await setup({ engines: ["claude", "opencode", "codex"] });
  await choose("project-commit-engine", "codex");
  typeInto(q<HTMLInputElement>("project-commit-codex-input")!, "gpt-x");
  await enter("project-commit-codex-input");
  expect(on.patches().at(-1)).toEqual({ local: { "/p": { commitMessage: { engine: "codex", codexModel: "gpt-x" } } } });
  expect(q("project-commit-engine-warning")).toBeNull();
  await setup();
  expect(q("project-commit-codex-input")).toBeNull();
  expect(q("project-commit-engine-warning")).toBeNull();
  await openSelect(q("project-commit-engine-select")!);
  expect(q("project-commit-engine-opencode")).not.toBeNull();
  expect(q("project-commit-engine-codex")).toBeNull();
  await setup({ overrides: { local: { "/p": { commitMessage: { engine: "codex" } } } } });
  expect(q("project-commit-engine-select")!.textContent).toContain("Codex");
  expect(q("project-commit-engine-warning")!.textContent).toContain("Codex is off");
});

it("a text field saves on Enter, empty unsets it, the placeholder is the global value", async () => {
  const { patches } = await setup();
  const input = q<HTMLInputElement>("project-inline-model-input")!;
  expect(input.placeholder).toBe("Global (haiku)");
  typeInto(input, "sonnet");
  await enter("project-inline-model-input");
  expect(patches()).toEqual([{ local: { "/p": { inlineTask: { model: "sonnet" } } } }]);
  expect(q("project-inline-model-status")!.textContent).toBe("Project");
  typeInto(input, "");
  await enter("project-inline-model-input");
  expect(patches()[1]).toEqual({});
});

it("the Codex model of inline tasks has a row where Codex is on", async () => {
  await setup();
  expect(q("project-inline-codex-input")).toBeNull();
  const { patches } = await setup({ engines: ["claude", "codex"] });
  typeInto(q<HTMLInputElement>("project-inline-codex-input")!, "mock-code");
  await enter("project-inline-codex-input");
  expect(patches()).toEqual([{ local: { "/p": { inlineTask: { codexModel: "mock-code" } } } }]);
});

it("a Project on another Side keys its entry by the Side and has no account row", async () => {
  const { patches } = await setup({ side: "wsl:Ubuntu" });
  expect(q("project-account")).toBeNull();
  expect(q("project-account-side")).not.toBeNull();
  await choose("project-effort", "low");
  expect(patches()).toEqual([{ "wsl:Ubuntu": { "/p": { effort: "low", engine: "claude" } } }]);
});

it("the daemon's refusal shows under the field", async () => {
  await setup({ refuse: "Jira URL must be https" });
  await choose("project-mode", "plan");
  expect(q("project-mode-error")!.textContent).toBe("Jira URL must be https");
  expect(q("project-mode-status")!.textContent).toBe("Global");
});

it("asks for the model list of the Project's Engine", async () => {
  const { loadModels } = await setup({ overrides: { local: { "/p": { engine: "opencode" } } } });
  expect(loadModels).toHaveBeenCalledWith("opencode");
});

it("Jira: a daemon without Jira per Project (no jiraTokens) shows no Jira group", async () => {
  await setup();
  expect(q("project-settings-jira")).toBeNull();
});

it("Jira: URL, ticket filter and template are overrides with the global value as placeholder; the Cloud email shows for a Cloud URL", async () => {
  const { patches } = await setup({ tokens: [GLOBAL_ORIGIN] });
  expect(q<HTMLInputElement>("project-jira-url-input")!.placeholder).toBe(`Global (${GLOBAL_ORIGIN})`);
  expect(q<HTMLInputElement>("project-jira-email-input")!.placeholder).toBe("Global (ann@example.com)");
  expect(q<HTMLInputElement>("project-jira-template-input")!.placeholder).toBe("Global ({type}/{key})");
  typeInto(q<HTMLInputElement>("project-jira-jql-input")!, "project = PRJ");
  await enter("project-jira-jql-input");
  typeInto(q<HTMLInputElement>("project-jira-url-input")!, "https://jira.example.com");
  await enter("project-jira-url-input");
  expect(patches().at(-1)).toEqual({ local: { "/p": { jira: { jql: "project = PRJ", url: "https://jira.example.com" } } } });
  expect(q("project-jira-url-status")!.textContent).toBe("Project");
  // A non-Cloud URL needs no email.
  expect(q("project-jira-email")).toBeNull();
  await click(q("project-jira-url-reset"));
  expect(patches().at(-1)).toEqual({ local: { "/p": { jira: { jql: "project = PRJ" } } } });
  expect(q("project-jira-email")).not.toBeNull();
});

it("Jira: without its own URL the Project uses the global token and cannot change it", async () => {
  const { requests } = await setup({ tokens: [GLOBAL_ORIGIN] });
  expect(q("project-jira-token-global")).not.toBeNull();
  expect(q("project-jira-token")).toBeNull();
  expect(requests("jira.token")).toEqual([]);
});

it("Jira: the token of a Project's own URL is saved, tested and cleared for that Project, never as the global one", async () => {
  const { requests } = await setup({ overrides: { local: { "/p": { jira: { url: "https://jira.example.com" } } } }, tokens: [GLOBAL_ORIGIN] });
  expect(q("project-jira-token-status")!.textContent).toBe("No token for https://jira.example.com");
  expect(q<HTMLButtonElement>("project-jira-test")!.disabled).toBe(true);
  typeInto(q<HTMLInputElement>("project-jira-token")!, "  tok-123 ");
  await click(q("project-jira-token-save"));
  expect(requests("jira.token")).toEqual([{ type: "jira.token", token: "tok-123", project: { side: "local", cwd: "/p" } }]);
  expect(q("project-jira-token-status")!.textContent).toBe("Token saved for https://jira.example.com");
  expect(document.body.innerHTML).not.toContain("tok-123");
  await click(q("project-jira-test"));
  expect(requests("jira.test")).toEqual([{ type: "jira.test", project: { side: "local", cwd: "/p" } }]);
  expect(q("project-jira-test-result")!.textContent).toBe("Connected as Dana Center");
  await click(q("project-jira-token-clear"));
  expect(requests("jira.token").at(-1)).toEqual({ type: "jira.token", token: null, project: { side: "local", cwd: "/p" } });
  expect(q("project-jira-token-status")!.textContent).toBe("No token for https://jira.example.com");
});

it("Jira: a Project on a Side sends its Side id; a token shared with the global settings or other Projects says so", async () => {
  const overrides = { "ssh:box": { "/p": { jira: { url: "https://jira.example.com/a" } } }, local: { "/x": { jira: { url: "https://jira.example.com/b" } } }, "wsl:U": { "/y": { jira: { url: GLOBAL_ORIGIN } }, "/z": { jira: { url: "https://other.example.com" } } } };
  const { requests } = await setup({ side: "ssh:box", overrides, tokens: [] });
  expect(q("project-jira-token-shared")!.textContent).toContain("1 other project.");
  typeInto(q<HTMLInputElement>("project-jira-token")!, "tok");
  await click(q("project-jira-token-save"));
  expect(requests("jira.token")[0]).toMatchObject({ project: { side: "ssh:box", cwd: "/p" } });
  await setup({ side: "ssh:box", overrides: { ...overrides, "ssh:box": { "/p": { jira: { url: GLOBAL_ORIGIN } } } }, tokens: [] });
  expect(q("project-jira-token-shared")!.textContent).toContain("global");
});

it("Jira: a refused token shows under the token", async () => {
  await setup({ overrides: { local: { "/p": { jira: { url: "https://jira.example.com" } } } }, tokens: [], refuse: "The token must be 1 to 2000 printable characters without spaces" });
  typeInto(q<HTMLInputElement>("project-jira-token")!, "tok");
  await click(q("project-jira-token-save"));
  expect(q("project-jira-token-error")!.textContent).toContain("printable");
});

it("Jira: the refused URL stays in the input and the message names the field", async () => {
  await setup({ tokens: [], refuse: "Jira URL must be an https address (http only for localhost or 127.0.0.1)" });
  typeInto(q<HTMLInputElement>("project-jira-url-input")!, "http://jira.example.com");
  await enter("project-jira-url-input");
  expect(q("project-jira-url-error")!.textContent).toContain("Jira URL must be an https address");
  expect(q<HTMLInputElement>("project-jira-url-input")!.value).toBe("http://jira.example.com");
});

it("Jira: a refused URL does not stay in the input once another field's save took the message away", async () => {
  await setup({ tokens: [], refuse: "Jira URL must be an https address", refuseWhen: "http://jira.example.com" });
  typeInto(q<HTMLInputElement>("project-jira-url-input")!, "http://jira.example.com");
  await enter("project-jira-url-input");
  expect(q("project-jira-url-error")).not.toBeNull();
  await choose("project-mode", "plan");
  expect(q("project-jira-url-error")).toBeNull();
  expect(q<HTMLInputElement>("project-jira-url-input")!.value).toBe("");
});

it("Jira: clearing a token that others use asks first and names who loses it", async () => {
  const overrides = { local: { "/p": { jira: { url: "https://jira.example.com" } }, "/x": { jira: { url: "https://jira.example.com" } } } };
  const { requests } = await setup({ overrides, tokens: ["https://jira.example.com"] });
  await click(q("project-jira-token-clear"));
  expect(requests("jira.token")).toEqual([]);
  expect(document.querySelector('[data-testid="project-jira-clear-dialog"]')!.textContent).toContain("1 other project");
  await click(document.querySelector('[data-testid="project-jira-clear-cancel"]'));
  expect(requests("jira.token")).toEqual([]);
  await click(q("project-jira-token-clear"));
  await click(document.querySelector('[data-testid="project-jira-clear-confirm"]'));
  expect(requests("jira.token")).toEqual([{ type: "jira.token", token: null, project: { side: "local", cwd: "/p" } }]);
});

it("Jira: the spinner is only on the button that runs (Test connection while testing, not while Save runs)", async () => {
  const overrides = { local: { "/p": { jira: { url: "https://jira.example.com" } } } };
  const spinner = () => q("project-jira-test")!.querySelector("svg.animate-spin");
  const saving = await setup({ overrides, tokens: [], hold: "jira.token" });
  typeInto(q<HTMLInputElement>("project-jira-token")!, "tok");
  await click(q("project-jira-token-save"));
  expect(spinner()).toBeNull();
  await saving.release();
  const testing = await setup({ overrides, tokens: ["https://jira.example.com"], hold: "jira.test" });
  await click(q("project-jira-test"));
  expect(spinner()).not.toBeNull();
  await testing.release();
  expect(spinner()).toBeNull();
});

const blurAfter = async (el: HTMLTextAreaElement | HTMLInputElement, v: string) => {
  typeInto(el, v);
  el.dispatchEvent(new FocusEvent("blur"));
  flushSync();
  await settle();
};

it("the commit message instruction row saves this project's key in the map and keeps the other projects' keys; blank removes only its key", async () => {
  const { sets } = await setup();
  const ta = q<HTMLTextAreaElement>("project-commit-instruction-input")!;
  expect(ta.placeholder).toBe("Global rule");
  await blurAfter(ta, "  Use Vietnamese.  ");
  expect(sets().at(-1)).toEqual({ git: { commitMessageInstructions: { "/other": "Other rule", "/p": "Use Vietnamese." } } });
  expect(q<HTMLTextAreaElement>("project-commit-instruction-input")!.value).toBe("Use Vietnamese.");
  await blurAfter(q<HTMLTextAreaElement>("project-commit-instruction-input")!, "   ");
  expect(sets().at(-1)).toEqual({ git: { commitMessageInstructions: { "/other": "Other rule" } } });
});

it("the Label row opens the name and icon dialog, saves into labels.projects with the other keys kept, and Reset removes only this key", async () => {
  const { sets } = await setup();
  expect(q("project-label-name")!.textContent).toBe("proj");
  await click(q("project-label-edit"));
  typeInto(document.querySelector<HTMLInputElement>('[data-testid="label-name"]')!, "  Shop  ");
  await click(document.querySelector<HTMLElement>('[data-testid="label-save"]'));
  expect(sets().at(-1)).toEqual({ labels: { projects: { "/other": { name: "Other" }, "/p": { name: "Shop" } } } });
  expect(document.querySelector('[data-testid="label-dialog"]')).toBeNull();
  expect(q("project-label-name")!.textContent).toBe("Shop");
  await click(q("project-label-edit"));
  await click(document.querySelector<HTMLElement>('[data-testid="label-reset"]'));
  expect(sets().at(-1)).toEqual({ labels: { projects: { "/other": { name: "Other" } } } });
});

it("a refused label stays in the label dialog with the daemon's message", async () => {
  await setup({ refuse: "Label name too long", refuseWhen: "labels" });
  await click(q("project-label-edit"));
  typeInto(document.querySelector<HTMLInputElement>('[data-testid="label-name"]')!, "x");
  await click(document.querySelector<HTMLElement>('[data-testid="label-save"]'));
  expect(document.querySelector('[data-testid="label-error"]')!.textContent).toBe("Label name too long");
});

it("a refused commit message instruction shows under the row; the label dialog returns focus to its button", async () => {
  await setup({ refuse: "Instruction too long", refuseWhen: "commitMessageInstructions" });
  await blurAfter(q<HTMLTextAreaElement>("project-commit-instruction-input")!, "x");
  expect(q("project-commit-instruction-error")!.textContent).toBe("Instruction too long");
  const edit = q("project-label-edit")!;
  await click(edit);
  await click(document.querySelector<HTMLElement>('[data-testid="label-cancel"]'));
  await settle();
  expect(document.activeElement).toBe(edit);
});
