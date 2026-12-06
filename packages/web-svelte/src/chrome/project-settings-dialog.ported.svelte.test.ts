// @module-tag user-visible
// Ported from packages/web/src/project-settings-dialog.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import type { ModelInfo, ProjectOverrides, Settings } from "@claude-ui/protocol";
import type { Request } from "@web/client.ts";
import ProjectSettingsDialog from "./project-settings-dialog.svelte";
import { openSelect, pickItem } from "./settings-test-utils.svelte";
import { jiraOf, jiraOriginOf } from "@web/project-settings.ts";

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

const MODELS: ModelInfo[] = [
  { value: "default", displayName: "Default (recommended)", description: "" },
  { value: "opus", displayName: "Opus", description: "" },
];

async function render({ side = "local", overrides = {}, refuse, tokens, hold, refuseWhen, projectPatch }: { projectPatch?: boolean; side?: string; overrides?: Settings["projects"]["overrides"]; refuse?: string; tokens?: string[]; hold?: string; refuseWhen?: string } = {}) {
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
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  const loadModels = vi.fn();
  await act(async () => {
    root!.render(ProjectSettingsDialog, { open: true, cwd: "/p", name: "proj", side: side, engines: ["claude", "opencode"], modelsOf: () => MODELS, loadModels: loadModels, request: request as never, onClose: () => {} });
  });
  const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const requests = (type: string) => calls.filter((c) => c.type === type);
  const patches = () => calls.filter((c) => c.type === "settings.set" && (c as { patch: { projects?: unknown } }).patch.projects).map((c) => (c as { patch: { projects: Settings["projects"] } }).patch.projects.overrides);
  const sets = () => calls.filter((c) => c.type === "settings.set").map((c) => (c as { patch: unknown }).patch);
  return { sets, q, patches, loadModels, requests, release: () => act(async () => release()) };
}
/** Opens the select of a row and picks one of its items. */
const choose = async (id: string, value: string) => {
  await openSelect(document.querySelector<HTMLElement>(`[data-testid="${id}-select"]`)!);
  await pickItem(document.querySelector<HTMLElement>(`[data-testid="${id}-${value}"]`)!);
};
const click = (el: HTMLElement | null | undefined) => act(async () => el!.click());

it("a daemon with the per-Project patch gets only this Project's entry (null when it empties) and never the whole map (GH-903)", async () => {
  const { q, requests, sets } = await render({ projectPatch: true, overrides: { local: { "/other": { mode: "auto" } }, "ssh:x": { "/p": { effort: "low" } } } });
  await choose("project-effort", "high");
  expect(requests("settings.project")[0]).toMatchObject({ side: "local", cwd: "/p", overrides: { effort: "high", engine: "claude" } });
  await click(q("project-effort-reset"));
  await click(q("project-engine-reset"));
  expect(requests("settings.project").at(-1)).toMatchObject({ side: "local", cwd: "/p", overrides: null });
  expect(sets()).toEqual([]);
});

it("commit message generator rows save under commitMessage and keep the other fields; the engine placeholder is the global one", async () => {
  const { q, patches } = await render();
  await choose("project-commit-engine", "opencode");
  expect(patches()).toEqual([{ local: { "/p": { commitMessage: { engine: "opencode" } } } }]);
  const input = q("project-commit-opencode-input") as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "deepseek/flash-1");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await settle();
  expect(patches()[1]).toEqual({ local: { "/p": { commitMessage: { engine: "opencode", openCodeModel: "deepseek/flash-1" } } } });
});

const GLOBAL_ORIGIN = "https://acme.atlassian.net";
const typeInto = (id: string, value: string) => {
  const input = document.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)!;
  return act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const enter = (id: string) => act(async () => void document.querySelector(`[data-testid="${id}"]`)!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));

it("Jira: clearing a token that others use asks first and names who loses it; an unshared token clears at once", async () => {
  const overrides = { local: { "/p": { jira: { url: "https://jira.example.com" } }, "/x": { jira: { url: "https://jira.example.com" } } } };
  const { q, requests } = await render({ overrides, tokens: ["https://jira.example.com"] });
  await click(q("project-jira-token-clear"));
  expect(requests("jira.token")).toEqual([]);
  const dialog = document.querySelector('[data-testid="project-jira-clear-dialog"]')!;
  expect(dialog.textContent).toContain("1 other project");
  await click(document.querySelector('[data-testid="project-jira-clear-cancel"]'));
  expect(requests("jira.token")).toEqual([]);
  await click(q("project-jira-token-clear"));
  await click(document.querySelector('[data-testid="project-jira-clear-confirm"]'));
  expect(requests("jira.token")).toEqual([{ type: "jira.token", token: null, project: { side: "local", cwd: "/p" } }]);
});

it("Jira: the spinner is only on the button that runs (Test connection while testing, not while Save or Clear runs)", async () => {
  const overrides = { local: { "/p": { jira: { url: "https://jira.example.com" } } } };
  const spinner = (q: (id: string) => HTMLElement | null) => q("project-jira-test")!.querySelector("svg.animate-spin");
  const saving = await render({ overrides, tokens: [], hold: "jira.token" });
  await typeInto("project-jira-token", "tok");
  await click(saving.q("project-jira-token-save"));
  expect(spinner(saving.q)).toBeNull();
  await saving.release();
  root?.unmount(); await settle();
  document.body.innerHTML = "";
  const testing = await render({ overrides, tokens: ["https://jira.example.com"], hold: "jira.test" });
  await click(testing.q("project-jira-test"));
  expect(spinner(testing.q)).not.toBeNull();
  await testing.release();
  expect(spinner(testing.q)).toBeNull();
});

const fill = async (el: HTMLTextAreaElement | HTMLInputElement, v: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  el.dispatchEvent(new FocusEvent("blur")); await settle();
};

it("the commit message instruction row saves this project's key in the map and keeps the other projects' keys; blank removes only its key (GH-902)", async () => {
  const { q, sets } = await render();
  const ta = q("project-commit-instruction-input") as HTMLTextAreaElement;
  expect(ta.placeholder).toBe("Global rule");
  await fill(ta, "  Use Vietnamese.  ");
  expect(sets().at(-1)).toEqual({ git: { commitMessageInstructions: { "/other": "Other rule", "/p": "Use Vietnamese." } } });
  expect((q("project-commit-instruction-input") as HTMLTextAreaElement).value).toBe("Use Vietnamese.");
  await fill(q("project-commit-instruction-input") as HTMLTextAreaElement, "   ");
  expect(sets().at(-1)).toEqual({ git: { commitMessageInstructions: { "/other": "Other rule" } } });
});

it("the Label row opens the name and icon dialog, saves into labels.projects with the other keys kept, and Reset removes only this key (GH-902)", async () => {
  const { q, sets } = await render();
  expect(q("project-label-name")!.textContent).toBe("proj");
  await click(q("project-label-edit"));
  const name = document.querySelector<HTMLInputElement>('[data-testid="label-name"]')!;
  await fill(name, "  Shop  ");
  await click(document.querySelector<HTMLElement>('[data-testid="label-save"]'));
  expect(sets().at(-1)).toEqual({ labels: { projects: { "/other": { name: "Other" }, "/p": { name: "Shop" } } } });
  expect(document.querySelector('[data-testid="label-dialog"]')).toBeNull();
  expect(q("project-label-name")!.textContent).toBe("Shop");
  await click(q("project-label-edit"));
  await click(document.querySelector<HTMLElement>('[data-testid="label-reset"]'));
  expect(sets().at(-1)).toEqual({ labels: { projects: { "/other": { name: "Other" } } } });
});

it("a refused commit message instruction shows under the row and keeps the typed text; the label dialog returns focus to its button", async () => {
  const { q } = await render({ refuse: "Instruction too long", refuseWhen: "commitMessageInstructions" });
  await fill(q("project-commit-instruction-input") as HTMLTextAreaElement, "x");
  expect(q("project-commit-instruction-error")!.textContent).toBe("Instruction too long");
  const edit = q("project-label-edit")!;
  await click(edit);
  await click(document.querySelector<HTMLElement>('[data-testid="label-cancel"]'));
  expect(document.activeElement).toBe(edit);
});
