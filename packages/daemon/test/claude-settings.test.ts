// @module-tag contract
// Claude Code's own settings through `/config` of a throwaway query (claude-settings.ts). USAGE is what CLI 2.1.358 printed for a bare `/config`.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createClaudeSettings } from "../src/claude-settings.ts";

const USAGE = "Usage: /config key=value [key=value ...]\n  autoCompact=true|false\n  autoConnectIde=true|false\n  editor=normal|vim\n  language=<value>\n  model=default|sonnet|opus|haiku|fable|best|sonnet[1m]|opus[1m]|fable[1m]|opusplan\n  outputStyle=default|Proactive|Concise|Explanatory|Learning\n  permissionMode=default|plan|acceptEdits|auto|dontAsk\n  switchModelsOnFlag=Switch automatically|Ask each time\n  theme=auto|dark|light\n  thinking=true|false\n  workflowSizeGuideline=unrestricted|small|medium|large\n  workflows=true|false\n  worktreeBaseRef=fresh|head";

/** A CLI that answers each command with `answer`, and its effective settings with `effective`. */
function claude(effective: object = {}, answer: (command: string) => string = (c) => (c === "/config" ? USAGE : "Set it"), more: { sources?: object[]; env?: (cwd: string) => NodeJS.ProcessEnv } = {}) {
  const commands: string[] = [];
  const options: any[] = [];
  const query = ((p: { prompt: AsyncIterable<any>; options: any }) => {
    options.push(p.options);
    return Object.assign(
      (async function* () {
        for await (const m of p.prompt) {
          commands.push(m.message.content);
          yield { type: "result", subtype: "success", result: answer(m.message.content) };
        }
      })(),
      { getSettings: async () => ({ effective, ...(more.sources && { sources: more.sources }) }), close: () => {} },
    );
  }) as never;
  return { settings: createClaudeSettings({ query, envFor: more.env ?? ((cwd) => ({ HOME: cwd })) }), commands, options };
}

describe("Claude Code settings", () => {
  it("lists only the keys that have an effect in claude-ui, with the value in effect or the CLI's default", async () => {
    const c = claude({ autoCompactEnabled: false, language: "German", worktree: { baseRef: "head" }, outputStyle: "Concise" });
    const { keys } = await c.settings.get("/work/proj");
    expect(keys.map((k) => [k.key, k.kind, k.value, k.scope])).toEqual([
      ["autoCompact", "toggle", false, "user"],
      ["language", "text", "German", "user"],
      ["model", "select", "default", "user"],
      ["outputStyle", "select", "Concise", "project"],
      ["thinking", "toggle", true, "user"],
      ["workflowSizeGuideline", "select", undefined, "user"],
      ["workflows", "toggle", true, "user"],
      ["worktreeBaseRef", "select", "head", "user"],
    ]);
    expect(keys.find((k) => k.key === "outputStyle")!.options).toEqual(["default", "Proactive", "Concise", "Explanatory", "Learning"]);
    expect(c.commands).toEqual(["/config"]);
    // A look at the settings runs no hook and leaves no transcript, with the env of the folder's account.
    expect(c.options[0]).toMatchObject({ cwd: "/work/proj", persistSession: false, settings: { disableAllHooks: true }, env: { HOME: "/work/proj" } });
  });

  it("offers no project setting without a project", async () => {
    const c = claude();
    expect((await c.settings.get()).keys.map((k) => k.key)).not.toContain("outputStyle");
    await expect(c.settings.set(undefined, "outputStyle", "Concise")).rejects.toMatchObject({ code: "config_failed" });
  });

  it("sets one key and answers with the settings as they are then", async () => {
    const c = claude();
    await c.settings.set("/work/proj", "language", "Brazilian Portuguese");
    expect(c.commands).toEqual(["/config", "/config language=Brazilian Portuguese", "/config"]);
  });

  it("a refusal of the CLI is the error, in its words", async () => {
    const refusal = "Couldn't save Thinking mode: Thinking can't be turned off for Opus 5.6";
    const c = claude({}, (command) => (command === "/config" ? USAGE : refusal));
    await expect(c.settings.set("/work/proj", "thinking", "false")).rejects.toMatchObject({ code: "config_failed", message: refusal });
  });

  it("a user key the project overrides keeps the user's own value, marked; a project in the home folder overrides nothing", async () => {
    const sources = [
      { source: "userSettings", settings: { model: "sonnet" } },
      { source: "projectSettings", settings: { model: "haiku", language: "French" } },
      { source: "localSettings", settings: { worktree: { baseRef: "head" } } },
    ];
    const effective = { model: "haiku", language: "French", worktree: { baseRef: "head" }, autoCompactEnabled: false };
    const c = claude(effective, undefined, { sources, env: () => ({ HOME: "/home/me" }) });
    const of = async (cwd: string) => Object.fromEntries((await c.settings.get(cwd)).keys.map((k) => [k.key, [k.value, !!k.overridden]]));
    expect(await of("/work/proj")).toMatchObject({ model: ["sonnet", true], language: [undefined, true], worktreeBaseRef: ["fresh", true], autoCompact: [false, false] });
    // The home folder's `.claude/settings.json` is the user file itself.
    expect((await of("/home/me")).model).toEqual(["haiku", false]);
  });

  it("the workflow size is read where the CLI keeps it, and is the set value when that file has none", async () => {
    const dir = mkdtempSync(join(tmpdir(), "claude-settings-"));
    try {
      const c = claude({}, undefined, { env: () => ({ HOME: "/nowhere", CLAUDE_CONFIG_DIR: dir }) });
      const size = async () => (await c.settings.get()).keys.find((k) => k.key === "workflowSizeGuideline")!.value;
      expect(await size()).toBeUndefined();
      const set = await c.settings.set(undefined, "workflowSizeGuideline", "large");
      expect(set.keys.find((k) => k.key === "workflowSizeGuideline")!.value).toBe("large");
      writeFileSync(join(dir, ".claude.json"), JSON.stringify({ workflowSizeGuideline: "small" }));
      expect(await size()).toBe("small");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // The CLI takes several `key=value` in one line: a value must not bring a second one.
  it.each([
    ["a key outside the list", "permissionMode", "dontAsk"],
    ["a second setting in a text value", "language", "French autoCompact=false"],
    ["one behind a tab", "language", "French\tautoCompact=false"],
    ["a line break", "language", "French\n/clear"],
    ["a value the key does not take", "workflows", "maybe"],
    ["an empty value", "language", " "],
    ["a long value", "language", "x".repeat(101)],
  ])("sends nothing for %s", async (_name, key, value) => {
    const c = claude();
    await expect(c.settings.set("/work/proj", key, value)).rejects.toMatchObject({ code: "config_failed" });
    expect(c.commands.filter((x) => x !== "/config")).toEqual([]);
  });
});
