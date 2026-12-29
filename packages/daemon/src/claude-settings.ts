// Claude Code's own settings for Settings > Engines > Claude (docs/spec.md "Config dialogs"): read and written by the CLI's `/config`,
// run in a throwaway query (no model call, no login). Only the keys that have an effect in a claude-ui session.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { query as sdkQuery, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { EngineConfigKey, EngineConfigResult } from "@claude-ui/protocol";
import { ConfigError } from "./config.ts";
import { queuedQuery } from "./session.ts";

/** Key of `/config` → its name in the settings (absent: kept in the CLI's `.claude.json` under the key's own name) and the value without one. */
const KEYS: Record<string, { setting?: string; fallback?: string | boolean; project?: true }> = {
  autoCompact: { setting: "autoCompactEnabled", fallback: true },
  language: { setting: "language" },
  model: { setting: "model", fallback: "default" },
  outputStyle: { setting: "outputStyle", fallback: "default", project: true },
  thinking: { setting: "alwaysThinkingEnabled", fallback: true },
  workflowKeywordTriggerEnabled: { setting: "workflowKeywordTriggerEnabled", fallback: true },
  workflowSizeGuideline: {},
  workflows: { setting: "enableWorkflows", fallback: true },
  worktreeBaseRef: { setting: "worktree.baseRef", fallback: "fresh" },
};
/** `/config` takes several `key=value` in one line, split at white space: a value holds no `=` and no control character. */
const TEXT = /^[^=\p{Cc}]{1,100}$/u;

type Settings = Record<string, unknown>;
type Source = { source: string; settings: Settings };
const at = (settings: unknown, path: string) => path.split(".").reduce<unknown>((o, part) => (o as Settings | undefined)?.[part], settings);
/** The CLI's global config file: what it keeps outside the settings. */
function globalConfig(env: NodeJS.ProcessEnv): Settings {
  try {
    return JSON.parse(readFileSync(join(env.CLAUDE_CONFIG_DIR || env.HOME || homedir(), ".claude.json"), "utf8")) as Settings;
  } catch {
    return {};
  }
}
/** The settings of the project at `cwd`, which win over the user's. None for the home folder: its `.claude/settings.json` is the user's own. */
function projectSettings(sources: Source[], cwd: string | undefined, env: NodeJS.ProcessEnv): Settings[] {
  if (!cwd || resolve(cwd, ".claude") === resolve(env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), ".claude"))) return [];
  return sources.filter((s) => s.source === "projectSettings" || s.source === "localSettings").map((s) => s.settings);
}

export function createClaudeSettings(o: { query?: typeof sdkQuery; envFor(cwd: string): NodeJS.ProcessEnv }) {
  /** The answer of the CLI to one command, and the settings after it: those in effect, and per source. */
  const run = (cwd: string, command: string) =>
    queuedQuery(
      async (q) => {
        for await (const m of q) {
          if (m.type !== "result") continue;
          const read = await (q as unknown as { getSettings?(): Promise<{ effective?: Settings; sources?: Source[] }> }).getSettings?.();
          return { text: m.subtype === "success" ? m.result : m.errors.join("\n"), settings: read?.effective ?? {}, sources: read?.sources ?? [] };
        }
        throw new Error("the CLI ended without an answer");
      },
      o.query,
      { cwd, persistSession: false, env: o.envFor(cwd) },
      (async function* (): AsyncGenerator<SDKUserMessage> {
        yield { type: "user", message: { role: "user", content: command }, parent_tool_use_id: null };
        // Open until the query is closed: the settings are asked after the answer.
        await new Promise(() => {});
      })(),
    );

  /** `cwd` absent: no project, so no project setting. */
  async function get(cwd?: string): Promise<EngineConfigResult> {
    const dir = cwd ?? homedir();
    const { text, settings, sources } = await run(dir, "/config");
    const env = o.envFor(dir);
    const project = projectSettings(sources, cwd, env);
    const user = sources.find((s) => s.source === "userSettings")?.settings;
    const keys = [...text.matchAll(/^\s*(\w+)=(.+)$/gm)].flatMap(([, key, takes]): EngineConfigKey[] => {
      const known = Object.hasOwn(KEYS, key!) ? KEYS[key!]! : undefined;
      if (!known || (known.project && !cwd)) return [];
      const kind = takes === "<value>" ? "text" : takes === "true|false" ? "toggle" : "select";
      // `/config` writes the user's settings: what the project overrides shows the user's own value, else a saved change looks refused.
      const overridden = !known.project && !!known.setting && project.some((s) => at(s, known.setting!) !== undefined);
      const found = known.setting ? at(overridden ? user : settings, known.setting) : at(globalConfig(env), key!);
      const value = typeof found === "string" || typeof found === "boolean" ? found : known.fallback;
      return [{ key: key!, kind, scope: known.project ? "project" : "user", ...(value !== undefined && { value }), ...(overridden && { overridden }), ...(kind === "select" && { options: takes!.split("|") }) }];
    });
    return { keys };
  }

  async function set(cwd: string | undefined, key: string, value: string): Promise<EngineConfigResult> {
    const refuse = (message: string) => new ConfigError("config_failed", message);
    const row = (await get(cwd)).keys.find((k) => k.key === key);
    if (!row) throw refuse(`${key} is no setting claude-ui changes here.`);
    const takes = row.kind === "toggle" ? ["true", "false"] : row.options;
    if (takes ? !takes.includes(value) : !TEXT.test(value) || !value.trim()) throw refuse(takes ? `${key} takes one of: ${takes.join(", ")}.` : `${key} takes up to 100 characters on one line, without "=".`);
    const { text } = await run(cwd ?? homedir(), `/config ${key}=${value}`);
    if (!text.startsWith("Set ")) throw refuse(text);
    const { keys } = await get(cwd);
    // A key outside the settings that its file does not show: the value just saved.
    return { keys: keys.map((k) => (k.key === key && !KEYS[key]!.setting && k.value === undefined ? { ...k, value } : k)) };
  }

  return { get, set };
}
