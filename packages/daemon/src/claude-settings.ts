// Claude Code's own settings for Settings > Engines > Claude (docs/spec.md "Config dialogs"): read and written by the CLI's `/config`,
// run in a throwaway query (no model call, no login). Only the keys that have an effect in a claude-ui session.
import { homedir } from "node:os";
import type { query as sdkQuery, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { EngineConfigKey, EngineConfigResult } from "@claude-ui/protocol";
import { ConfigError } from "./config.ts";
import { queuedQuery } from "./session.ts";

/** Key of `/config` → its name in the settings (absent: kept outside them, its value is not known) and the value without one. */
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

export function createClaudeSettings(o: { query?: typeof sdkQuery; envFor(cwd: string): NodeJS.ProcessEnv }) {
  /** The answer of the CLI to one command, and the settings in effect after it. */
  const run = (cwd: string, command: string) =>
    queuedQuery(
      async (q) => {
        for await (const m of q) {
          if (m.type !== "result") continue;
          const settings = (await (q as unknown as { getSettings?(): Promise<{ effective?: Record<string, unknown> }> }).getSettings?.())?.effective;
          return { text: m.subtype === "success" ? m.result : m.errors.join("\n"), settings: settings ?? {} };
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
    const { text, settings } = await run(cwd ?? homedir(), "/config");
    const keys = [...text.matchAll(/^\s*(\w+)=(.+)$/gm)].flatMap(([, key, takes]): EngineConfigKey[] => {
      const known = Object.hasOwn(KEYS, key!) ? KEYS[key!]! : undefined;
      if (!known || (known.project && !cwd)) return [];
      const kind = takes === "<value>" ? "text" : takes === "true|false" ? "toggle" : "select";
      const found = known.setting?.split(".").reduce<unknown>((at, part) => (at as Record<string, unknown> | undefined)?.[part], settings);
      const value = typeof found === "string" || typeof found === "boolean" ? found : known.fallback;
      return [{ key: key!, kind, scope: known.project ? "project" : "user", ...(value !== undefined && { value }), ...(kind === "select" && { options: takes!.split("|") }) }];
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
    return get(cwd);
  }

  return { get, set };
}
