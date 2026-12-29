// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelInfo } from "@claude-ui/protocol";
import { clearDrafts } from "@web/drafts.ts";
import { appRows, legacyRows, type AppRowsCtx } from "@web/commands.ts";
import { ALL_CAPABILITIES } from "@claude-ui/protocol";
import { CLAUDE_APP_COMMANDS } from "../../../daemon/src/app-command-tables.ts";
import PromptBox from "./prompt-box.svelte";

Element.prototype.scrollIntoView ??= () => {};
const models: ModelInfo[] = [{ value: "default", displayName: "Default (recommended)", description: "" }];
const noop = () => {};
const tick = () => new Promise((r) => setTimeout(r, 0));
let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
  localStorage.clear();
  clearDrafts();
});

function render(over: Record<string, unknown> = {}) {
  const props = $state({
    commands: [],
    models,
    model: "default",
    onModel: noop,
    effort: "default",
    onEffort: noop,
    mode: "default",
    modes: ["default", "acceptEdits", "plan"],
    onMode: noop,
    onUpload: async () => "/tmp/u/x.txt",
    onPrompt: async () => {},
    onSearch: async () => [] as string[],
    label: "Prompt",
    placeholder: "Ask",
    ...over,
  } as never) as Record<string, unknown>;
  app = mount(PromptBox as never, { target: document.body, props });
  flushSync();
  const box = document.querySelector("textarea")!;
  const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  return { box, byId, props };
}
function type(box: HTMLTextAreaElement, text: string) {
  box.value = text;
  box.setSelectionRange(text.length, text.length);
  box.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
}
const key = (box: HTMLElement, init: KeyboardEventInit) => {
  box.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  flushSync();
};

describe("prompt box", () => {
  it("Enter sends the text and clears the box; a failed prompt goes back with the error", async () => {
    const onPrompt = vi.fn(() => Promise.reject(new Error("no session s1")));
    const { box, byId } = render({ onPrompt });
    type(box, "hello");
    key(box, { key: "Enter" });
    expect(onPrompt).toHaveBeenCalledWith("hello", []);
    await tick();
    flushSync();
    expect(box.value).toBe("hello");
    expect(byId("prompt-error")!.textContent).toContain("no session s1");
  });

  it("cold cache: the held prompt comes back with the dock; Compact and send resends it with cold compact, Don't ask again sets the setting, Esc is Send", async () => {
    const onPrompt = vi.fn(async (_t: string, _i: string[], cold?: string) => (cold ? {} : { cold: { tokens: 150_000, cap: 60_000 } }));
    const onColdSetting = vi.fn();
    const { box, byId } = render({ onPrompt, onColdSetting });
    type(box, "after the pause");
    key(box, { key: "Enter" });
    await tick();
    flushSync();
    expect(box.value).toBe("after the pause");
    expect(byId("cold-cache")!.textContent).toContain("Cache expired. Quick compact first? ~150k → ~60k tokens");
    byId("cold-cache-remember")!.click();
    flushSync();
    byId("cold-cache-compact")!.click();
    flushSync();
    expect(onColdSetting).toHaveBeenCalledWith("always");
    expect(onPrompt).toHaveBeenLastCalledWith("after the pause", [], "compact");
    await tick();
    flushSync();
    expect(byId("cold-cache")).toBeNull();
    expect(box.value).toBe("");
    // Esc in the box = Send.
    onPrompt.mockImplementationOnce(async () => ({ cold: { tokens: 1, cap: 1 } }));
    type(box, "second");
    key(box, { key: "Enter" });
    await tick();
    flushSync();
    key(box, { key: "Escape" });
    expect(onPrompt).toHaveBeenLastCalledWith("second", [], "send");
    expect(onColdSetting).toHaveBeenCalledTimes(1);
  });

  it("cold cache: Esc closes an open slash menu first; the dock takes it only with no menu open", async () => {
    const onPrompt = vi.fn(async (_t: string, _i: string[], cold?: string) => (cold ? {} : { cold: { tokens: 10, cap: 5 } }));
    const { box, byId } = render({ onPrompt, commands: [{ name: "help", description: "Help" }] });
    type(box, "hello");
    key(box, { key: "Enter" });
    await tick();
    flushSync();
    expect(byId("cold-cache")).not.toBeNull();
    type(box, "/he");
    expect(document.querySelector("#command-picker, [role=listbox]")).not.toBeNull();
    key(box, { key: "Escape" });
    expect(onPrompt).toHaveBeenCalledTimes(1);
    key(box, { key: "Escape" });
    expect(onPrompt).toHaveBeenLastCalledWith("/he", [], "send");
  });

  it("while blocked the box says so, keeps the prompt and sends nothing", () => {
    const onPrompt = vi.fn(async () => {});
    const { box, byId } = render({ onPrompt, blocked: "A terminal CLI turn is running in this session" });
    expect(byId("external-turn")!.textContent).toContain("A terminal CLI turn is running");
    expect(byId("external-turn")!.getAttribute("role")).toBe("status");
    type(box, "after");
    key(box, { key: "Enter" });
    expect(onPrompt).not.toHaveBeenCalled();
    expect(box.value).toBe("after");
  });

  it("Shift+Tab cycles the permission mode", () => {
    const onMode = vi.fn();
    const { box } = render({ onMode });
    key(box, { key: "Tab", shiftKey: true });
    expect(onMode).toHaveBeenCalledWith("acceptEdits");
  });

  it('bash mode: "!" at caret 0 enters it and is not inserted; Enter runs the trimmed command', () => {
    const onBash = vi.fn(async () => {});
    const { box, byId } = render({ onBash });
    key(box, { key: "!" });
    expect(byId("bash-mode")).not.toBeNull();
    type(box, " ls ");
    key(box, { key: "Enter" });
    expect(onBash).toHaveBeenCalledWith("ls");
    expect(box.value).toBe("");
    expect(byId("bash-mode")).toBeNull();
  });

  it("Alt+Enter queues while idle, with a queue given", () => {
    const onQueue = vi.fn(async () => {});
    const onPrompt = vi.fn(async () => {});
    const { box } = render({ onQueue, onPrompt });
    type(box, "later");
    key(box, { key: "Enter", altKey: true });
    expect(onQueue).toHaveBeenCalledWith("later", []);
    expect(onPrompt).not.toHaveBeenCalled();
    expect(box.value).toBe("");
  });

  it("a slash picks a command from the picker with Enter-free Tab insert; Esc dismisses", () => {
    const { box } = render({ commands: [{ name: "compact", description: "Compact" }] });
    type(box, "/co");
    expect(document.querySelector("#command-picker")).not.toBeNull();
    key(box, { key: "Escape" });
    expect(document.querySelector("#command-picker")).toBeNull();
  });

  it("the @ picker searches for the typed query and Enter inserts the path", async () => {
    const onSearch = vi.fn(async () => ["src/a.ts"]);
    const { box } = render({ onSearch });
    type(box, "see @sr");
    await tick();
    flushSync();
    expect(onSearch).toHaveBeenCalledWith("sr");
    expect(document.querySelector('[data-testid="mention-picker"]')).not.toBeNull();
    key(box, { key: "Enter" });
    expect(box.value).toContain("@src/a.ts");
  });

  it("/btw <question> opens an Aside instead of sending; /btw alone asks for a question", () => {
    const onAside = vi.fn(async () => {});
    const onPrompt = vi.fn(async () => {});
    const { box, byId } = render({ onAside, onPrompt });
    type(box, "/btw why");
    key(box, { key: "Enter" });
    expect(onAside).toHaveBeenCalledWith("why");
    expect(onPrompt).not.toHaveBeenCalled();
    type(box, "/btw");
    key(box, { key: "Enter" });
    expect(byId("prompt-error")).not.toBeNull();
  });

  it("/models of a daemon before App commands opens the model chooser and sends nothing; /variants without variants shows the reason, a dimmed row and keeps the text", async () => {
    const onPrompt = vi.fn(async () => {});
    const onDialog = vi.fn();
    const extraCommands = legacyRows({ ...ALL_CAPABILITIES, providers: true }, { variants: false, agents: false, share: false, prompts: 1, empty: false, thinking: true, timestamps: false });
    const { box, byId } = render({ onPrompt, onDialog, extraCommands });
    type(box, "/models");
    key(box, { key: "Enter" });
    await tick();
    expect(onPrompt).not.toHaveBeenCalled();
    expect(onDialog).not.toHaveBeenCalled();
    expect(box.value).toBe("");
    expect(byId("session-model")!.getAttribute("aria-expanded")).toBe("true");
    type(box, "/vari");
    expect(document.querySelector('#command-picker [aria-disabled="true"]')?.textContent).toContain("This model has no reasoning variants");
    type(box, "/variants");
    key(box, { key: "Enter" });
    expect(byId("prompt-error")!.textContent).toContain("This model has no reasoning variants");
    expect(box.value).toBe("/variants");
    expect(onPrompt).not.toHaveBeenCalled();
  });

  describe("App commands", () => {
    const opus: ModelInfo = { value: "opus", displayName: "Opus", description: "", supportsEffort: true, supportedEffortLevels: ["low", "high"] };
    const ctx: AppRowsCtx = { session: true, variants: true, agents: false, share: false, prompts: 1, empty: false, thinking: true, timestamps: false, planMode: true, canUsage: true, canContext: true, forkAt: true, forkSession: true, running: false };
    const caps = { ...ALL_CAPABILITIES, appCommands: CLAUDE_APP_COMMANDS };
    const app_ = (over: Record<string, unknown> = {}, rows: Partial<AppRowsCtx> = {}) => {
      const fns = { onPrompt: vi.fn(async () => {}), onDialog: vi.fn(), onModel: vi.fn(), onEffort: vi.fn(), onMode: vi.fn() };
      const r = render({ ...fns, caps, models: [...models, opus], model: "opus", extraCommands: appRows(CLAUDE_APP_COMMANDS, { ...ctx, ...rows }), ...over });
      const send = (text: string) => (type(r.box, text), key(r.box, { key: "Enter" }));
      return { ...r, ...fns, ...(over as typeof fns), send };
    };

    it("/model and /effort with a value apply it; a value nothing matches opens the picker", () => {
      const x = app_();
      x.send("/model opus");
      expect(x.onModel).toHaveBeenCalledWith("opus");
      x.send("/effort high");
      expect(x.onEffort).toHaveBeenCalledWith("high");
      expect(x.box.value).toBe("");
      x.send("/model nonsense");
      expect(x.byId("session-model")!.getAttribute("aria-expanded")).toBe("true");
      expect(x.onPrompt).not.toHaveBeenCalled();
    });

    it.each([
      ["/effort", "effort-select"],
      ["/permissions", "mode-select"],
    ])("%s opens its picker and sends nothing; closing it gives the focus back to the box", async (command, id) => {
      const x = app_();
      x.box.focus();
      x.send(command);
      await tick();
      expect(x.byId(id)!.getAttribute("aria-expanded")).toBe("true");
      expect(x.onPrompt).not.toHaveBeenCalled();
      key(document.activeElement as HTMLElement, { key: "Escape" });
      await tick();
      await tick();
      expect(x.byId(id)!.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(x.box);
    });

    it("/context opens the context meter and gives the focus back; without usage it says so and keeps the text", async () => {
      const usage = { totalTokens: 10, maxTokens: 100, percentage: 10, categories: [] };
      const x = app_({ usage });
      x.box.focus();
      x.send("/context");
      await tick();
      expect(x.byId("context-meter")!.getAttribute("aria-expanded")).toBe("true");
      key(document.activeElement as HTMLElement, { key: "Escape" });
      await tick();
      await tick();
      expect(document.activeElement).toBe(x.box);
      x.props.usage = undefined;
      flushSync();
      x.send("/context");
      expect(x.box.value).toBe("/context");
      expect(x.byId("prompt-error")!.textContent).toContain("/context has nothing to show");
    });

    it("/usage asks the app with a plan meter; other UIs go to the app with their argument", () => {
      const x = app_();
      x.send("/usage");
      expect(x.onDialog).toHaveBeenLastCalledWith("usage");
      x.send("/rename New title");
      expect(x.onDialog).toHaveBeenLastCalledWith("rename", "New title");
    });

    it("an unsupported built-in keeps the text, shows the reason and sends nothing, also with no dialogs", () => {
      const x = app_({ onDialog: undefined, commands: [{ name: "compact", description: "", argumentHint: "" }] });
      x.send("/vim");
      expect(x.box.value).toBe("/vim");
      expect(x.byId("prompt-error")!.textContent).toContain("/vim");
      expect(x.onPrompt).not.toHaveBeenCalled();
    });

    it("while the settings cannot be changed, /model keeps the text with the reason", () => {
      const x = app_({ settingsDisabled: true, blocked: "Codex is off" });
      x.send("/model opus");
      expect(x.box.value).toBe("/model opus");
      expect(x.byId("prompt-error")!.textContent).toContain("Codex is off");
      expect(x.onModel).not.toHaveBeenCalled();
    });

    it("/plan <text> sends the text only after the mode changed; a failed change gives the text back", async () => {
      let done!: (ok: boolean) => void;
      const onMode = vi.fn(() => new Promise<boolean>((r) => (done = r)));
      const x = app_({ onMode });
      x.send("/plan fix it");
      expect(onMode).toHaveBeenCalledWith("plan");
      expect(x.box.value).toBe("");
      await tick();
      expect(x.onPrompt).not.toHaveBeenCalled();
      done(true);
      await tick();
      expect(x.onPrompt).toHaveBeenCalledWith("fix it", []);
      x.send("/plan again");
      done(false);
      await tick();
      flushSync();
      expect(x.box.value).toBe("/plan again");
      expect(x.onPrompt).toHaveBeenCalledTimes(1);
    });

    it("/plan <text> gives the text back when the box is blocked by the time the mode changed", async () => {
      let done!: (ok: boolean) => void;
      const x = app_({ onMode: () => new Promise<boolean>((r) => (done = r)) });
      x.send("/plan fix it");
      x.props.blocked = "A terminal turn runs";
      flushSync();
      done(true);
      await tick();
      flushSync();
      expect(x.onPrompt).not.toHaveBeenCalled();
      expect(x.box.value).toBe("/plan fix it");
    });
  });

  it("an unsent prompt comes back after a remount and is gone once sent", () => {
    const first = render({ draftKey: "s1" });
    type(first.box, "unsent");
    window.dispatchEvent(new Event("pagehide"));
    unmount(app!);
    document.body.innerHTML = "";
    const second = render({ draftKey: "s1" });
    expect(second.box.value).toBe("unsent");
    key(second.box, { key: "Enter" });
    expect(second.box.value).toBe("");
  });

  it("an insert goes to the caret and is reported as inserted", () => {
    const onInserted = vi.fn();
    const { box, props } = render({ onInserted });
    type(box, "hello");
    props.insert = "/name";
    flushSync();
    expect(box.value).toBe("/name hello");
    expect(onInserted).toHaveBeenCalled();
  });
});
