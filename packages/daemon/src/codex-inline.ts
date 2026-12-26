// The inline task of a Codex session (docs/spec.md "Codex engine", "Inline task"): one turn of a fresh thread that has only what the call grants. The run itself is codex-run.ts.
import { lstatSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { PermissionMode } from "@claude-ui/protocol";
import { policyOf, START_POLICY, stricterOf } from "./codex-modes.ts";
import { callRun, Run, type RunHost, type Verdict } from "./codex-run.ts";
import { ToolError } from "./daemon-mcp.ts";
import type { BackgroundRun } from "./inline-background.ts";
import { INLINE_OUTPUT_TOKENS, withDenials, type InlineHooks, type InlineResult, type InlineSpec } from "./inline-types.ts";
import { clean, clip, INLINE_SYSTEM } from "./opencode-inline.ts";

type Json = Record<string, any>;
type Grant = Pick<InlineSpec, "tools" | "mcp">;

/** A small context, and no tool that the call did not grant: no subagents, no web, no apps or plugins (they bring MCP servers), no questions. */
const LEAN = {
  "agents.enabled": false,
  "features.multi_agent": false,
  "features.multi_agent_v2": false,
  "features.wake_on_agent_messages": false,
  "features.goals": false,
  "features.memories": false,
  "features.image_generation": false,
  "features.view_image": false,
  "features.apps": false,
  "features.plugins": false,
  "features.default_mode_request_user_input": false,
  web_search: "disabled",
  include_permissions_instructions: false,
  include_environment_context: true,
  project_doc_max_bytes: 0,
  "skills.include_instructions": false,
  suppress_unstable_features_warning: true,
};
/** The permission profile of a run without `Bash`. */
const PROFILE = "claude-ui-inline";

const has = ({ tools }: Grant, ...names: InlineSpec["tools"]) => names.some((t) => tools.includes(t));

/**
 * What a run without `Bash` may do in every mode: read, without network. A rule of the user (`rules/*.rules`, `prefix_rule(…, decision="allow")`) lets a
 * command run outside any sandbox, unasked, except when a path is denied to it: so the profile denies one, the login of Codex, that no task needs.
 */
const readOnly = (codexHome: string) => ({ [PROFILE]: { filesystem: { ":root": "read", [join(codexHome, "auth.json")]: "deny" }, network: { enabled: false } } });

const codexHomeOf = (env: NodeJS.ProcessEnv) => resolve(env.CODEX_HOME || join(env.HOME || homedir(), ".codex"));

/** `mcp_servers` of the thread: every server that is not granted is off. `servers`: those of the configuration, the only ones a thread without plugins has. */
export function mcpGrants(grants: readonly string[], servers: Record<string, Json>): Record<string, Json> {
  const names = Object.keys(servers).filter((n) => servers[n]?.enabled !== false);
  /** The server that `match` finds by its name, else by the name that Codex gives it in a tool. */
  const find = (match: (name: string) => boolean) => {
    const exact = names.filter(match);
    const found = exact.length ? exact : names.filter((n) => match(clean(n)));
    // `a` and `a__b` both start the name of a tool of `a__b`.
    const most = Math.max(...found.map((n) => n.length));
    const longest = found.filter((n) => n.length === most);
    return longest.length === 1 ? longest[0] : undefined;
  };
  const whole = new Set<string>();
  const some = new Map<string, Set<string>>();
  for (const g of grants) {
    const one = g.startsWith("mcp__") ? g.slice(5) : undefined;
    const name = find((n) => (one ? one.startsWith(`${n}__`) && one.length > n.length + 2 : n === g));
    if (!name) throw new ToolError(`This session has no MCP server for ${g}. ${names.length ? `Configured: ${names.join(", ")}.` : "None is configured."}`);
    if (!one) {
      whole.add(name);
      continue;
    }
    const tool = one.slice((one.startsWith(`${name}__`) ? name : clean(name)).length + 2);
    const only: unknown = servers[name]!.enabled_tools;
    if (Array.isArray(only) && !only.includes(tool)) throw new ToolError(`The configuration of the MCP server ${name} does not enable the tool ${tool}.`);
    some.set(name, (some.get(name) ?? new Set()).add(tool));
  }
  return Object.fromEntries(Object.keys(servers).flatMap((n) => (whole.has(n) ? [] : [[n, some.has(n) ? { enabled_tools: [...some.get(n)!] } : { enabled: false }]])));
}

/** The path without links; undefined: a link that leads nowhere, whose target a write would make. */
function realOf(path: string): string | undefined {
  try {
    return realpathSync(path);
  } catch {
    if (lstatSync(path, { throwIfNoEntry: false })) return undefined;
    const up = dirname(path);
    const parent = up === path ? path : realOf(up);
    return parent && join(parent, basename(path));
  }
}
/** What Codex's own sandbox keeps read-only in a workspace: a file there changes what the user's tools run. */
const PROTECTED = new Set([".git", ".codex", ".agents"]);

/** The file is one that a mode with file edits changes unasked. */
export function inWorkspace(cwd: string, file: string): boolean {
  const real = realOf(resolve(cwd, file));
  const root = realOf(cwd);
  if (!real || !root) return false;
  const rel = relative(root, real);
  return !!rel && !isAbsolute(rel) && !rel.split(sep).some((part) => part === ".." || PROTECTED.has(part.toLowerCase()));
}

/** The verdicts that the grant decides. The sandbox of a run without `Bash` is read-only, so Codex asks for each change of a file. */
export const judgeOf =
  (grant: Grant, mode: PermissionMode, cwd: string) =>
  (kind: "command" | "file" | "mcp", now: PermissionMode, paths: readonly string[]): Verdict | undefined => {
    if (kind === "mcp" || has(grant, "Bash")) return undefined;
    // To leave the sandbox, to type into a terminal, to use the network.
    if (kind === "command" || !has(grant, "Write", "Edit")) return "decline";
    const by = stricterOf(mode, now);
    if (by === "plan" || by === "dontAsk") return "decline";
    if (by === "bypassPermissions") return "accept";
    return by !== "default" && paths.length > 0 && paths.every((p) => inWorkspace(cwd, p)) ? "accept" : "ask";
  };

function instructions(grant: Grant, shell: boolean) {
  if (has(grant, "Bash")) return INLINE_SYSTEM;
  const commands = shell ? "Commands run in a read-only sandbox without network: use them to read and search. One that needs more is refused, so do not ask for it." : "You cannot run commands.";
  return `${INLINE_SYSTEM} ${commands} ${has(grant, "Write", "Edit") ? "Change files with apply_patch only." : "You cannot change files."}`;
}

/** The model of the run with its effort: the one of the call, else of the setting, else of the session. */
async function modelOf(host: RunHost, wanted: string | undefined) {
  const own = await host.model();
  if (!wanted || wanted === own.model) return own;
  const { data } = await host.server.request<{ data: Json[] }>("model/list", {});
  const row = data.find((m) => m.model === wanted);
  if (!row) throw new ToolError(`Codex has no model ${wanted}. Available: ${data.filter((m) => !m.hidden).map((m) => m.model).join(", ")}.`);
  const levels: unknown[] = (row.supportedReasoningEfforts ?? []).map((e: Json) => e.reasoningEffort);
  return { model: wanted, effort: own.effort && levels.includes(own.effort) ? own.effort : ((row.defaultReasoningEffort as string | undefined) ?? null) };
}

/** A run that goes on after its call. */
export type CodexBackground = BackgroundRun & {
  /** Its commands keep the policy of `mode`; without Bash each request is judged by the mode of the session then. */
  bash: boolean;
  mode?: PermissionMode;
  /** Its end is shown and the model is told. */
  done?: Promise<unknown>;
};

/** `EngineSession.inlineTask` of Codex. Rejects when no turn ran: the call then failed. */
export async function inlineTask(host: RunHost, spec: InlineSpec, hooks: InlineHooks, background?: CodexBackground): Promise<InlineResult> {
  const at = Date.now();
  const modes = host.modes();
  const cardId = hooks.toolUseId;
  const { cwd } = host;
  if (!modes || !cardId || !cwd) throw new ToolError("An inline task needs a running turn of this session.");
  const mode = stricterOf(modes.turn, modes.now);
  const run = new Run(mode, { title: spec.title, maxOutput: INLINE_OUTPUT_TOKENS, ...(spec.maxTurns && { maxTurns: spec.maxTurns }), judge: judgeOf(spec, mode, cwd), ...(background && { background: true as const }) });
  const bash = has(spec, "Bash");
  const shell = bash || has(spec, "Read", "Grep", "Glob");
  let model = "";
  if (background) {
    background.mode = mode;
    background.progress = () => ({ model: model || background.model, turns: run.collector.turns, tokens: run.collector.tokens, steps: run.collector.steps() });
  }
  const end = await callRun(host, run, cardId, hooks.signal, async () => {
    const chosen = await modelOf(host, spec.model || hooks.settings?.codexModel);
    model = chosen.model;
    const { config } = await host.server.request<{ config?: Json }>("config/read", { cwd });
    const servers = mcpGrants(spec.mcp, config?.mcp_servers ?? {});
    const { sandbox, ...asks } = START_POLICY;
    const { sandboxPolicy, collaborationMode, ...policy } = policyOf(mode, chosen.model, chosen.effort);
    return {
      thread: {
        method: "thread/start",
        params: {
          cwd,
          model,
          ...asks,
          ...(bash ? { sandbox } : { permissions: PROFILE }),
          baseInstructions: instructions(spec, shell),
          developerInstructions: "",
          config: { ...LEAN, ...(!shell && { "features.shell_tool": false }), ...(!bash && { permissions: readOnly(codexHomeOf(host.server.env())) }), ...(Object.keys(servers).length && { mcp_servers: servers }) },
        },
      },
      turn: {
        input: [{ type: "text", text: spec.text }],
        ...policy,
        // Codex's own reviewer (auto mode) must not let a command out of the sandbox.
        ...(bash ? { sandboxPolicy } : { ...asks, permissions: PROFILE }),
        // The instructions of Codex's Plan mode ask for a plan; what the run may do is in its policy.
        collaborationMode: { ...collaborationMode, mode: "default" },
      },
    };
  }).catch((err: Error) => Promise.reject(err instanceof ToolError ? err : new ToolError(err.message)));
  // Codex refused the turn, or ended before it.
  if (end.status === "error" && !run.turnId) throw new ToolError(end.error ?? "The inline task failed.");
  const { collector } = run;
  const steps = collector.steps();
  return withDenials(
    { ...end, ...(end.status !== "done" && steps.length && { steps }), ...clip(collector.text()), model, turns: collector.turns, tokens: collector.tokens, filesChanged: collector.filesChanged(), durationMs: Date.now() - at },
    collector.denials.list(),
  );
}
