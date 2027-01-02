// The OpenCode Engine (ADR 0012, docs/spec.md "OpenCode engine"): sessions run on the daemon's OpenCode server (opencode-server.ts). One event
// stream of the server feeds every open session; prompts, permissions and questions go back as HTTP calls.
import { OPENCODE_APP_COMMANDS } from "./app-command-tables.ts";
import { limitOfApiError, type LimitStop } from "./opencode-limit.ts";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { inlineNoticeText, inlineOrphan, agentMentions, capabilitiesFromSupport, gapReason, isPeerText, permissionModesFor, type ConfigCapabilities, type Effort, type EffortLevel, type EngineCapabilities, type ModelInfo, type Part, type PermissionMode, type PermissionUpdate, type Question, type RewindMode, type RewindPreview, type SlashCommand, type SupportTable } from "@claude-ui/protocol";
import { ASIDE_NO_EDIT } from "./aside.ts";
import { AUTO_MODE_COMMANDS, matchAutoModeCommand, runAutoModeCommand, type AutoModeCommand } from "./auto-mode-commands.ts";
import { buildPolicyPrompt } from "./auto-mode-prompt.ts";
import { decisionLogOn, logDir, readDecisionLog, type DecisionLog, type LabelRecord } from "./auto-mode-log.ts";
import { AutoMode, BlockHold, blockMessage, blockReason, classifierDir, DEFAULT_OPTIONS, type AutoOptions, type AutoVerdict } from "./opencode-auto-mode.ts";
import { readProjectInstructions } from "./auto-mode-instructions.ts";
import type { OneShotRequest } from "./opencode-oneshot.ts";
import { DeniedRetryError, NO_AUTO_MODE } from "./denied-retry.ts";
import { type CompactPlan, type Engine, type EngineSession, type Reply, type Restored } from "./engine.ts";
import { ASSISTANT_SERVER, DAEMON_SERVER, ToolError } from "./daemon-mcp.ts";
import { findCall, isDaemonCardTool, MCP_KEYS, mcpKeys, mcpName, mcpTimeoutMs, noAlways, showDaemonCard, WORKER_START, wild, type McpServerKey } from "./opencode-shared.ts";
import { errorKey, errorText, firstLine } from "./opencode-errors.ts";
import { ascending } from "./opencode-id.ts";
import { INLINE_SYSTEM, InlineCollector, clip, inlinePermission, lastAssistantText } from "./opencode-inline.ts";
import { INLINE_BACKGROUND_TIMEOUT_MS, INLINE_ENDED_KEEP, INLINE_ENDED_KEEP_MS, INLINE_TIMEOUT_MS, withDenials, type ForkResult, type ForkSpec, type InlineHooks, type InlineResult, type InlineSpec, type InlineTaskOutput } from "./inline-types.ts";
import { FORK_PREAMBLE, forkAt } from "./opencode-fork.ts";
import { mapTool, openCodeParts, OpenCodeMapper, type OpenCodeMessage, type OpenCodeTodo } from "./opencode-parts.ts";
import { OpenCodeHttpError, type OpenCodeServer } from "./opencode-server.ts";
import { contentBefore, type PatchPart, type SnapshotSource } from "./opencode-snapshot.ts";
import { StopControl } from "./opencode-stop.ts";
import { mapLimit } from "./session-scan.ts";
import { configDir } from "./token.ts";
import { markdownStyleSystem } from "./markdown-style.ts";
import { shellNoticeText, type OpenCodeShells, type ShellEvent } from "./opencode-shells.ts";
import { visualizeSystem } from "./visualize.ts";
import type { Session, SessionOpts, SessionSettings } from "./session.ts";

/** Modes OpenCode sessions accept (`auto`: the daemon's classifier decides the asks, GH-1195). `plan` is the `plan` agent (GH-684): accepted as input, never offered. */
export const OPENCODE_MODES: PermissionMode[] = ["config", "default", "acceptEdits", "auto", "dontAsk", "plan", "bypassPermissions"];
/** Modes offered: config first (the default, GH-705); plan is the plan agent (GH-684). */
export const OPENCODE_PERMISSION_MODES: PermissionMode[] = ["config", "default", "acceptEdits", "auto", "dontAsk", "bypassPermissions"];
/** What OpenCode 1 has: every feature of the table except the Claude account features. */
export const OPENCODE_SUPPORT: SupportTable = {
  shell: "supported", permissions: "supported", questions: "supported", interrupt: "supported", deniedRetry: { gap: NO_AUTO_MODE }, subagents: "supported", backgroundSubagents: "supported", inlineTask: "supported", forkRun: "supported", rewind: "supported", fileRewind: "supported", steering: "supported",
  effort: "supported", aside: "supported", forkAt: "supported", agents: "supported", contextUsage: "supported", planMeter: { gap: "OpenCode reports no plan usage." }, account: { gap: "OpenCode has no Claude account switch; providers sign in instead." }, providers: "supported", slashCommands: "supported", quickCompact: "supported", quickCompactInPlace: "supported", quickCompactKeepsTasks: "supported",
  share: "supported", idleStop: "supported",
  forkSession: "supported", review: "supported", goal: { gap: "OpenCode has no goal." },
};
/** What the config dialogs (MCP servers, skills, plugins) can do on OpenCode 1. */
export const OPENCODE_CONFIG: ConfigCapabilities = { mcpScopes: ["project", "user"], pluginRemoveScopes: ["project", "user"], mcpTransports: ["stdio", "http"], skillStates: ["on", "ask", "off"], gaps: { mcpTools: "OpenCode does not list the tools of a server.", skillTokens: "OpenCode does not report a token count.", pluginSwitch: "OpenCode has no switch for a plugin. Uninstall removes it from opencode.json.", pluginUpdate: "OpenCode has no update for a plugin.", pluginCatalog: "OpenCode has no plugin catalog. Type an npm package or a path.", pluginRemoveScope: "A plugin found in a plugins folder (.opencode/plugins or ~/.config/opencode/plugins) is removed by deleting its file.", pluginStatus: "OpenCode reports no load result or error for a plugin.", marketplaces: "OpenCode has no marketplaces." } };
export const OPENCODE_CAPABILITIES: EngineCapabilities = capabilitiesFromSupport(OPENCODE_SUPPORT, { permissionModes: OPENCODE_PERMISSION_MODES, config: OPENCODE_CONFIG, appCommands: OPENCODE_APP_COMMANDS });

export type Rule = { permission: string; pattern: string; action: "allow" | "ask" | "deny" };
/** An entry of `GET /agent`. */
export type OpenCodeAgent = { name: string; description?: string; mode?: string; hidden?: boolean | null; permission: Rule[] };
/** The agents a user chooses from (OpenCode's own filter): primary or all, not hidden. */
export const primaryAgents = (list: OpenCodeAgent[]) => list.filter((a) => !a.hidden && a.mode !== "subagent");
/** The agents a prompt can `@`-mention: not hidden, not primary-only (mode subagent or all). */
export const subagents = (list: OpenCodeAgent[]) => list.filter((a) => !a.hidden && (a.mode === "subagent" || a.mode === "all"));
/**
 * The rules of `permission` that must win over the permission mode: each deny rule and the rules that follow a deny covering their permission (the
 * exceptions to it: plan's plan-file `edit` allow). An agent's allow rules before that (`bash * allow`) are not appended: they would turn
 * Ask before edits into allow, while the deny still wins.
 */
export const denialsOf = (permission: readonly Rule[]): Rule[] => {
  const denies: string[] = [];
  return permission.filter((r) => {
    if (r.action === "deny") denies.push(r.permission);
    // A deny on a wildcard permission (`*`) covers the permissions its pattern matches: their later rules are its exceptions too.
    return denies.some((d) => wild(d, r.permission));
  });
};
const MARK = "claude-ui";
const marker = (pattern: string): Rule => ({ permission: MARK, pattern, action: "allow" });
const star = (permission: string, action: Rule["action"]): Rule => ({ permission, pattern: "*", action });
const ANSWERED = "Answered in OpenCode";
const ENDED_SUBAGENT = "The background subagent ended";
/**
 * OpenCode answers 499 to every read of lazy state whose first load a client cut off: MCP (GH-682) and providers (GH-679). 1.19.5 keeps the interruption
 * until the folder's instance is disposed (providers: for the whole server, until a restart); every turn in a broken MCP folder then aborts before the
 * model call, with no `session.error`. So the rule of the daemon: a request that waits for such a load (`GET /mcp`, `POST /mcp`, `GET /command`, the
 * disconnect, `GET /config/providers`) is never aborted (`timeoutMs: 0`). A caller that must not wait long races it against a timer and leaves the
 * request running; it never passes a signal that fires.
 */
export const brokenState = (err: unknown) => err instanceof OpenCodeHttpError && err.status === 499;
/** How long a daemon tool's card waits for the call's input, in steps of 50 ms. */
const INPUT_WAIT_STEPS = 100;
/** What the model reads when that input never came for a tool that always asks. */
const NO_INPUT = "claude-ui could not show this call to the user for approval, so it did not run. Call the tool again.";
/** A provider read still answered 499 after the folder's instance was disposed: OpenCode's provider state is broken server-wide (only a restart clears it). */
export class ProviderStateBroken extends Error {
  constructor() {
    super("OpenCode's provider state is broken for the whole server");
  }
}
const SELF_ABORT = "OpenCode ended this turn on its own before the model answered (MessageAbortedError); claude-ui did not stop it.";
const MCP_RELOADED = "OpenCode's MCP servers for this folder had failed to load, so claude-ui reloaded the folder in OpenCode. Send the prompt again.";
const MCP_HEALTHY = "OpenCode's MCP servers for this folder work again. Send the prompt again.";
const MCP_BROKEN_BUSY = "OpenCode's MCP servers for this folder failed to load; claude-ui reloads the folder when the turn running in it ends. Send the prompt again then.";
const sameKeys = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((k) => b.has(k));
export { mcpName, type McpServerKey };
/** The message of a request refused in Don't ask mode: the model reads it as the user's feedback. */
export const DONT_ASK = "Don't ask mode: this call is not pre-approved";

/**
 * The rules a permission mode appends to a session (OpenCode evaluates last match wins; rules cannot be removed through the API, so a mode
 * change appends a whole new block). Marker rules (`claude-ui`) match no tool: they tell a restore which mode is in force and where the
 * "always allow" rules start. `agentRules`: the current agent's denials (`denialsOf`), appended after the mode's rules: OpenCode evaluates the
 * session's rules after the agent's, so without them a custom agent's `edit: deny` (or plan's) would lose to the mode.
 * `config` has no tool rules of its own: OpenCode's config and the agent decide (GH-705).
 * shortcut: every mode change appends one block; fine for hundreds of switches.
 */
export function modeBlock(mode: PermissionMode, always: Rule[], agentRules: Rule[], { readOnly = false, mcp, daemon, assistant, agent, config, agentAsks = [] }: { /** `dontAsk` mode: the agent's own `ask` rules, which become denials. */ agentAsks?: Rule[]; /** The session's own claude-ui server's rules (`DaemonMcp.openCodeRules`), when attached. */ daemon?: Rule[]; /** The Assistant's own server's rules, when attached. */ assistant?: Rule[]; /** `config` mode: the agent's whole ruleset, re-applied to undo an earlier block's tool rules; absent on create. */ config?: Rule[]; readOnly?: boolean; /** The session's own orchestration MCP server name, when attached. */ mcp?: string; /** The agent the block was written for. */ agent?: string } = {}): Rule[] {
  const asks = [star("webfetch", "ask"), star("websearch", "ask")];
  const rules =
    mode === "config" ? (config ?? [])
    : mode === "bypassPermissions" ? ["bash", "edit", "webfetch", "websearch", "external_directory", "doom_loop"].map((p) => star(p, "allow"))
    // Auto mode (GH-1195): Accept edits' rules (the marker `mode:auto` tells it apart); the engine has the classifier answer each ask.
    : mode === "acceptEdits" || mode === "auto" ? [star("bash", "ask"), star("edit", "allow"), ...asks]
    // Don't ask: whatever would ask is denied; the always-allow rules (after the block's denies) are the pre-approved calls.
    : mode === "dontAsk" ? [...["bash", "edit", "webfetch", "websearch", "external_directory", "doom_loop"].map((p) => star(p, "deny")), ...agentAsks.map((a): Rule => ({ ...a, action: "deny" }))]
    : [star("bash", "ask"), star("edit", "ask"), ...asks];
  // Orchestration MCP servers are attached per folder: hide every session's tools but the own ones; worker_start asks (the user's gate on new workers).
  // The claude-ui servers are per session too: every session's tools are hidden but the own ones.
  const orchestration = [star(`${DAEMON_SERVER}-*`, "deny"), ...(daemon ?? []), star(`${ASSISTANT_SERVER}-*`, "deny"), ...(assistant ?? []), star("orchestration-*", "deny"), ...(mcp ? [star(`${mcp}_*`, "allow"), ...(mode === "bypassPermissions" ? [] : [star(`${mcp}_worker_start`, mode === "dontAsk" ? "deny" : "ask")])] : [])];
  // A read-only Aside: the last matching rule hides edit, write and apply_patch, whatever the mode allows.
  return [marker(`mode:${mode}`), ...(agent ? [marker(`agent:${agent}`)] : []), ...rules, ...agentRules, ...orchestration, ...(readOnly ? [star("edit", "deny")] : []), marker("always"), ...always, ...denialTail(always, agentRules, readOnly)];
}
/**
 * The agent's and the Aside's denials again after the always rules (last match wins), so an always-allow rule never beats them (GH-705). The repeated
 * denials include the agent's `ask` rules after its deny; an always rule that the denials answer with `ask` (not `deny`) is appended once more, so
 * Always allow holds there (GH-713).
 */
export const denialTail = (always: readonly Rule[], agentRules: Rule[], readOnly: boolean): Rule[] => {
  const denials = [...agentRules, ...(readOnly ? [star("edit", "deny")] : [])];
  if (!always.length || !denials.length) return [];
  // An always rule answered with `ask` comes again, followed by the denials after that ask: they may overlap its wildcard (`git push *` vs `git push --force*`).
  // Ordered by the position of the ask, so a later group's denials never re-ask an earlier always rule.
  const again = always
    .map((a) => ({ a, k: denials.map((d) => wild(d.permission, a.permission) && wild(d.pattern, a.pattern)).lastIndexOf(true) }))
    .filter(({ k }) => k >= 0 && denials[k]!.action === "ask")
    .sort((x, y) => x.k - y.k);
  return [marker("denials"), ...denials, ...again.flatMap(({ a, k }) => [a, ...denials.slice(k + 1)])];
};
const lastMarker = (rules: readonly Rule[], test: (pattern: string) => boolean) => rules.map((r) => r.permission === MARK && test(r.pattern)).lastIndexOf(true);
/** The "always allow" rules of a session: every `always` section after the last mode marker (a block's and each later save's), up to the next marker, without duplicates. */
export const alwaysOf = (rules: readonly Rule[]): Rule[] => {
  const out: Rule[] = [];
  let inAlways = false;
  for (const r of rules.slice(lastMarker(rules, (p) => p.startsWith("mode:")) + 1)) {
    if (r.permission === MARK) inAlways = r.pattern === "always";
    else if (inAlways && !out.some((o) => o.permission === r.permission && o.pattern === r.pattern && o.action === r.action)) out.push(r);
  }
  return out;
};
/** The rules of the last block (all rules when there is none). */
const lastBlock = (rules: readonly Rule[]) => rules.slice(Math.max(lastMarker(rules, (p) => p.startsWith("mode:")), 0));
/** The agent of the last block, undefined for a session without one (or a block from before agents). */
export const agentOf = (rules: readonly Rule[]): string | undefined => {
  const block = lastBlock(rules);
  const i = lastMarker(block, (p) => p.startsWith("agent:"));
  return i < 0 ? undefined : block[i]!.pattern.slice(6);
};
/** The mode of the last block, undefined for a session without one. */
export const modeOf = (rules: readonly Rule[]): PermissionMode | undefined => {
  const i = lastMarker(rules, (p) => p.startsWith("mode:"));
  return i < 0 ? undefined : (rules[i]!.pattern.slice(5) as PermissionMode);
};

/** A running inline task (or Fork run): the child session's events feed `notify`. */
type InlineRun1 = { notify: (e: Payload) => void; ui: boolean; /** Call `callId` of the run was denied. */ deny?: (callId: string) => void; /** An inline task's input: a call that comes later is matched by it. */ input?: Record<string, unknown>; /** A background run's task id: its call is the one whose placeholder result names it. */ taskId?: string; /** Events seen while the run has no call (newest kept). */ early?: Payload[]; /** Takes the call `callId` as the run's own (late match). */ attach?: (callId: string) => void };
/** The newest events an inline run keeps while it has no call (the call's event may come after the run started). */
const EARLY_EVENTS = 500;
const INLINE_TOOL = `mcp__${DAEMON_SERVER}__inline_task`;
/** A running background inline run (GH-1075). */
type BgInline1 = { title: string; startedAt: number; model: string; ac: AbortController; callId?: string; /** Its child session: asks of the run name it. */ childId?: string; col?: InlineCollector; silent?: true; /** A stop (card, model, list) came: a run that ends `done` after it still ends stopped. */ stopRequested?: true };
type PermissionAsked = { id: string; sessionID: string; permission: string; patterns?: string[]; metadata?: Record<string, unknown>; always?: string[]; tool?: { callID?: string } };
type QuestionAsked = { id: string; sessionID: string; questions: { question: string; header: string; options: { label: string; description: string }[]; multiple?: boolean }[]; tool?: { callID?: string } };
type Status = { type: "idle" | "busy" | "retry"; attempt?: number; message?: string; /** `retry`: when the next attempt starts (epoch ms of OpenCode's clock). */ next?: number; /** `retry`: OpenCode's action for the failure (upsell link). */ action?: { title?: string; label?: string; link?: string } };
/** What the `model_retry` part carries. */
type Retry = { attempt: number; message: string; next?: number; action?: { label: string; link: string; title?: string } };
type Payload = { type: string; properties: Record<string, any> };

/** What `begin()` and `resync()` read of a session: stored messages (and those of its subagents), busy state, pending requests of the folder. */
/** A Fork run's fork session (sessions.json `forkOf`): its messages after `prefix` show under the call `callId`. */
export type ForkLink = { forkId: string; callId: string; prefix: number };
/** An inline task's session (sessions.json `inlineOf`): its messages show under the call `callId`. */
export type InlineLink = { inlineId: string; callId: string; /** The inline session's call ids the user denied (its stored states carry no denial). */ denied?: string[] };
export type OpenCodeHistory = { messages: OpenCodeMessage[]; children: Record<string, OpenCodeMessage[]>; /** The fork sessions of the Fork runs of this session with their messages. */ forks: (ForkLink & { messages: OpenCodeMessage[] })[]; /** The inline task sessions of this session with their messages. */ inlines: (InlineLink & { messages: OpenCodeMessage[] })[]; busy: boolean; /** OpenCode is waiting to retry the model call (its status `retry`: counts as busy). */ retry?: Retry; /** The message OpenCode's `revert` cuts the conversation at (it and everything after are hidden). */ revert?: string; permission: Rule[]; permissions: PermissionAsked[]; questions: QuestionAsked[] };

/** The `model_retry` state of a `retry` status: the first line of the reason (OpenCode may append more). */
export const retryOf = (s: Status): Retry => {
  let message = firstLine(s.message ?? "");
  const a = s.action;
  let link: string | undefined;
  try {
    // Only an https link with a label is actionable.
    if (a && typeof a.link === "string" && new URL(a.link).protocol === "https:") link = a.link;
  } catch {}
  const label = typeof a?.label === "string" ? a.label.trim() : "";
  const action = link && label ? { label, link, ...(typeof a?.title === "string" && a.title && { title: a.title }) } : undefined;
  // The link shows as the action: cut the trailing " - <link>" of the reason.
  if (action && message.endsWith(` - ${action.link}`)) message = message.slice(0, -` - ${action.link}`.length);
  return { attempt: s.attempt ?? 1, message, ...(typeof s.next === "number" && { next: s.next }), ...(action && { action }) };
};

export async function loadOpenCodeHistory(server: OpenCodeServer, id: string, cwd: string, forkLinks: ForkLink[] = [], inlineLinks: InlineLink[] = []): Promise<OpenCodeHistory> {
  // No timeout: reopening a session after a restart reads a cold folder, whose first answer takes more than 3 s; giving up would lose the session.
  const at = { directory: cwd, timeoutMs: 0 };
  const [all, row, status, permissions, questions] = await Promise.all([
    server.request<OpenCodeMessage[]>(`/session/${id}/message`, at),
    server.request<{ permission?: Rule[]; revert?: { messageID: string } | null }>(`/session/${id}`, at).catch(() => ({}) as { permission?: Rule[]; revert?: null }),
    server.request<Record<string, Status>>("/session/status", at).catch(() => ({}) as Record<string, Status>),
    server.request<PermissionAsked[]>("/permission", at).catch(() => []),
    server.request<QuestionAsked[]>("/question", at).catch(() => []),
  ]);
  const revert = row.revert?.messageID;
  const cut = revert ? all.findIndex((m) => m.info.id === revert) : -1;
  const messages = cut < 0 ? all : all.slice(0, cut);
  const childIds = messages.flatMap((m) => m.parts.map((p) => p.state?.metadata?.sessionId).filter((c): c is string => typeof c === "string"));
  const children = Object.fromEntries(await mapLimit(childIds, 4, async (c) => [c, await server.request<OpenCodeMessage[]>(`/session/${c}/message`, at).catch(() => [])] as const));
  // A fork whose session is gone (deleted in OpenCode) shows as its call only.
  const calls = new Set(messages.flatMap((m) => m.parts.flatMap((p) => (p.callID ? [p.callID] : []))));
  const forks = (await mapLimit(forkLinks.filter((f) => calls.has(f.callId)), 4, async (f) => ({ ...f, messages: await server.request<OpenCodeMessage[]>(`/session/${f.forkId}/message`, at).catch(() => undefined) }))).flatMap((f) => (f.messages ? [{ ...f, messages: f.messages }] : []));
  // An inline task whose session is gone shows as its call only.
  const inlines = (await mapLimit(inlineLinks.filter((l) => calls.has(l.callId)), 4, async (l) => ({ ...l, messages: await server.request<OpenCodeMessage[]>(`/session/${l.inlineId}/message`, at).catch(() => undefined) }))).flatMap((l) => (l.messages ? [{ ...l, messages: l.messages }] : []));
  const st = status[id];
  return { messages, children, forks, inlines, busy: st?.type === "busy" || st?.type === "retry", ...(st?.type === "retry" && { retry: retryOf(st) }), revert, permission: row.permission ?? [], permissions, questions };
}

/**
 * `GET /config/providers`: the connected providers with their models (`variants`: the model's reasoning variants by name) and the default model per provider.
 * The rest is what OpenCode 1 picks the model of a `default` session from (`Provider.defaultModel`): `model` (`provider/model`) and `configured` (the keys of its
 * `provider` block) of the folder's merged config (`GET /config`), and `recent` (`model.json` in OpenCode's state folder, the recent models of its own UI).
 */
type ProviderList = {
  providers: { id: string; name: string; models: Record<string, { name: string; limit?: { context?: number }; variants?: Record<string, unknown> }> }[];
  default?: Record<string, string>;
  model?: string;
  configured?: string[];
  recent?: { providerID: string; modelID: string }[];
};
const EFFORT_ORDER: EffortLevel[] = ["low", "medium", "high", "xhigh", "max"];
/** The effort levels of a model: its variant names that are effort levels (`none`, `minimal` are not), in effort order. */
const levelsOf = (m?: { variants?: Record<string, unknown> }) => EFFORT_ORDER.filter((l) => l in (m?.variants ?? {}));
/**
 * The model a `default` session runs on, in OpenCode 1's order (`Provider.defaultModel`, 1.19.5): the config's `model` (when it names a connected provider and a
 * model, GH-1212; OpenCode uses an unconnected provider's `model` anyway and fails the prompt, the Default row shows the next rule instead); else the first recent model that still exists; else the first connected provider listed in the config's `provider` block (any provider when
 * the block is empty or absent) with its `default` entry, its best model (GH-1220). `default` is a map per provider, in the order of the providers.
 */
const defaultOf = (r: ProviderList) => {
  const cut = r.model?.indexOf("/") ?? -1;
  const fromConfig = cut > 0 && cut < r.model!.length - 1 && r.providers.some((x) => x.id === r.model!.slice(0, cut)) ? [r.model!.slice(0, cut), r.model!.slice(cut + 1)] : undefined;
  const recent = r.recent?.find((e) => r.providers.find((x) => x.id === e.providerID)?.models[e.modelID]);
  const listed = Object.entries(r.default ?? {}).find(([p]) => !r.configured?.length || r.configured.includes(p));
  const [provider, model] = fromConfig ?? (recent ? [recent.providerID, recent.modelID] : listed) ?? [];
  const p = r.providers.find((x) => x.id === provider);
  return p && model ? { p, id: model, m: p.models[model] } : undefined;
};
/** Default, then every provider's models under the provider name; a model with reasoning variants offers them as effort levels. `supportsAutoMode` on every row: Auto mode (GH-1195) is the daemon's classifier, not a feature of the model. */
export function modelsFrom(r: ProviderList): ModelInfo[] {
  const effort = (m?: { variants?: Record<string, unknown> }) => {
    const levels = levelsOf(m);
    return levels.length ? { supportsEffort: true, supportedEffortLevels: levels } : {};
  };
  const def = defaultOf(r);
  const name = def ? `Default (${def.p.name} ${def.m?.name ?? def.id})` : "Default";
  return [{ value: "default", displayName: name, description: "", supportsAutoMode: true, ...effort(def?.m) }, ...r.providers.flatMap((x) => Object.entries(x.models).map(([id, m]) => ({ value: `${x.id}/${id}`, displayName: m.name, description: "", group: x.name, supportsAutoMode: true, ...effort(m) })))];
}
/** The models of the connected providers of `cwd`'s OpenCode instance (`GET /config/providers`; none: the server's own folder). Never cut off; rejects when it fails. */
export const openCodeModels = (engine: OpenCodeEngine, cwd?: string): Promise<ModelInfo[]> => engine.providerList(cwd, { strict: true, recent: true }).then(modelsFrom);

/**
 * A multi-select answer is the chosen labels joined with ", ": cut it at the option labels (longest first), so a label holding ", " stays whole; the rest is the user's own text.
 * shortcut: only for answers without `choices` (a client that sends none); the web sends `choices`. Free text that starts with a label and ", ", or equals a label, is still read as that label.
 */
export function splitLabels(value: string, labels: string[]): string[] {
  const out: string[] = [];
  const byLength = [...labels].sort((a, b) => b.length - a.length);
  for (let rest = value; rest; ) {
    const hit = byLength.find((l) => rest === l || rest.startsWith(`${l}, `));
    const part = hit ?? rest;
    out.push(part);
    rest = rest.length > part.length ? rest.slice(part.length + 2) : "";
  }
  return out;
}

type TurnEnd = { done: Promise<void>; resolve: () => void };
/** The longest a prompt sent after Stop waits for the aborted turn to end. */
const TURN_END_WAIT_MS = 10_000;
/** How long a prompt request that answered after a Stop is watched for the turn it may start in OpenCode. */
const STALE_WATCH_MS = 1000;
/** How long the Stop waits for OpenCode's answer to the abort before it reads the turn's end anyway (the request keeps running). */
const ABORT_WAIT_MS = 3000;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Commands the daemon itself runs for an OpenCode session (OpenCode's web app has them as session commands, not server commands). */
export const LOCAL_COMMANDS: SlashCommand[] = [
  { name: "compact", aliases: ["summarize"], description: "Summarize the conversation to free context", argumentHint: "" },
  { name: "undo", description: "Undo the last message and its file changes", argumentHint: "" },
  { name: "redo", description: "Redo the last undone message", argumentHint: "" },
  { name: "clear", description: "Start a new session; this one stays in the history (also /new, /reset)", argumentHint: "" },
  ...AUTO_MODE_COMMANDS,
];
/** `/new` and `/reset` are `/clear` (as in Claude's list); a server command of any of these names is shadowed. */
export const CLEAR_ALIASES = ["clear", "new", "reset"];
const LOCAL_NAMES = [...LOCAL_COMMANDS.map((c) => c.name), ...CLEAR_ALIASES, "summarize"];
/** Makes the new OpenCode session of a /clear in the folder with the settings of the old one (not tracked: `onCleared` tracks it); undefined when the folder is being removed. */
export type CreateHeir = (cwd: string, settings: SessionSettings) => Promise<Session | undefined>;
/**
 * OpenCode `/clear`: a new OpenCode session takes over the chat view (the same `onCleared` + `session_cleared` hand-over as Claude's); the old one stays untouched and idle.
 * Refused while a turn runs. A failure is a notice on the old session (no `session_cleared`).
 */
export async function clearSession(session: Session, opts: SessionOpts, settings: SessionSettings, createHeir: CreateHeir | undefined, notice: (text: string) => void, handedOver: () => void): Promise<void> {
  if (session.currentState() !== "idle" || session.pendingCount()) return notice("Stop the turn first");
  try {
    if (!createHeir) throw new Error("not supported");
    const heir = await createHeir(session.cwd, settings);
    if (!heir) throw new Error("the folder is gone");
    opts.onCleared?.(heir, session);
    session.emit({ type: "session_cleared", id: randomUUID(), sessionId: heir.id });
    // The prompts the server moved to the heir on `session_cleared` start on its idle state.
    heir.setState("idle");
    handedOver();
  } catch (err) {
    notice(`/clear failed: ${(err as Error).message}`);
  }
}
/** `/visualize [what]`: the daemon's own command, listed while the setting is on and OpenCode has no `visualize` of its own (docs/spec.md "Inline visualizations"). */
const VISUALIZE_COMMAND: SlashCommand = { name: "visualize", description: "Draw the answer as an inline visualization", argumentHint: "[what to draw]" };
export const withVisualize = (list: SlashCommand[], on: boolean) => (on && !list.some((c) => c.name === "visualize") ? [...list.slice(0, LOCAL_COMMANDS.length), VISUALIZE_COMMAND, ...list.slice(LOCAL_COMMANDS.length)] : list);
/** The label an answer on a card makes: allow once / always, or reject; Stop and the rest make none. */
export const labelOf = (r: Reply): LabelRecord["reply"] | undefined => (r.kind === "allow" ? (r.decision === "allow_always" ? "always" : "once") : r.kind === "deny" ? "reject" : undefined);
const dataUrlMime = (url: string) => /^data:([^;,]+)/.exec(url)?.[1] ?? "image/png";

class OpenCodeSession implements EngineSession {
  private model: string;
  private permissionMode: PermissionMode;
  private effort: Effort;
  staleLogin = false;
  private readonly mapper = new OpenCodeMapper();
  /** "Always allow" rules of this session (the ones in OpenCode's session ruleset after the last `always` marker). */
  private always: Rule[] = [];
  /** The mode of the block last written to OpenCode, undefined when the session has none. */
  private written: PermissionMode | undefined;
  /** OpenCode auto mode's classifier (GH-1195); no `oneShot` = it never decides (every ask shows its card). */
  private readonly auto = new AutoMode({
    transcript: () => this.session.transcript(),
    model: () => this.engine.autoModel?.() || this.ownModel(),
    options: () => this.engine.autoOptions?.() ?? DEFAULT_OPTIONS,
    log: { append: (r) => this.engine.autoLog?.append(r) ?? Promise.resolve() },
    meta: () => ({ sessionId: this.id, engine: "opencode", project: this.session.cwd }),
    oneShot: (r) => (this.engine.oneShot ? this.engine.oneShot(r) : Promise.reject(new Error("no classifier call on this OpenCode"))),
    cwd: classifierDir,
    instructions: () => readProjectInstructions(this.session.cwd),
    // The picker shows what is true: the mode becomes Edit automatically (the same rules, every ask a card); picking Auto mode again resumes. If the switch fails, the asks still show cards (the classifier is stopped).
    onPaused: () =>
      void this.setPermissionMode("acceptEdits").then(
        () => this.occurrence("auto_paused", "Auto mode stopped deciding for this session after too many blocks. The mode is now Edit automatically and every ask shows its card; pick Auto mode to resume."),
        (err) => {
          console.error("auto mode: could not switch to Edit automatically:", (err as Error).message);
          this.occurrence("auto_paused", "Auto mode stopped deciding for this session after too many blocks. Every ask shows its card; pick Auto mode again to resume.");
        },
      ),
  });
  /** Auto mode's classifier runs in flight by ask id: aborted when the ask is settled elsewhere or the turn stops. */
  private readonly autoRuns = new Map<string, AbortController>();
  /** Auto mode's blocks waiting for the other asks of their OpenCode session (GH-1213). */
  private readonly hold = new BlockHold();
  private readonly reqs = new Map<string, { kind: "permission" | "question"; permission?: string; always?: string[]; callId?: string; /** The session that asked (a background subagent's own). */ sessionId?: string; questions?: Question[] }>();
  private turnAt = 0;
  private aborted = false;
  private failed = false;
  /** The turn ended on a provider usage / rate limit (GH-973): `finish()` tells the auto-continue scheduler. */
  private limit: LimitStop | undefined;
  private resyncing: Promise<void> | undefined;
  /** Stop was pressed since the last prompt: a prompt still waiting for the stream is not sent. */
  private stopped = false;
  /** When the last prompt was posted, Infinity while it is on its way (OpenCode may not be busy yet: a resync must not end that turn). */
  private sentAt = 0;
  /** The agent chosen with `setAgent`, the plan alias, or followed from OpenCode's own UI; else the worker link's agent, else build. */
  private chosen: string | undefined;
  /** When `chosen` was last set (ms): a user message OpenCode created before it does not switch the agent back (GH-905). */
  private chosenAt = 0;
  /** The agent of the last block written (the block holds its denials). */
  private writtenAgent: string | undefined;
  /** A followed agent switch is being written (one block per switch, however many `message.updated` events). */
  private following = false;
  /** A bash mode command (`POST /shell`, no model call) is running as the turn: its end sends no `turn_result`. */
  private shellRun = false;
  /** Settles when the running turn goes idle. */
  private turnEnd: TurnEnd | undefined;
  /** Tokens and model of the last completed assistant message of this session (its context window use). */
  /** The message OpenCode's revert cuts the conversation at, undefined when none (a prompt clears it: OpenCode removes the cut messages then). */
  private revertAt: string | undefined;
  /** Names of the commands last listed: `/name` of one of them runs it. */
  private commandNames = new Set<string>();
  private usage: { tokens: NonNullable<OpenCodeMessage["info"]["tokens"]>; providerID: string; modelID: string } | undefined;
  /** The MCP servers attached to OpenCode: orchestration (on, no unkept Aside) and claude-ui (a tool group enabled); `writtenMcp`: those the last block written has rules for. */
  private mcpOn = new Set<McpServerKey>();
  /** Asks that waited for their input once (`awaitsInput`). */
  private readonly inputAwaited = new Set<string>();
  private writtenMcp: Set<McpServerKey>;
  private attaching: Promise<void> | undefined;
  /** The assistant message OpenCode aborted on its own in this turn (no Stop, no `session.error`). */
  private selfAbort: string | undefined;
  /** The user messages of the running turn (its prompt, steering ones): only an answer to one of them can be a self-abort of this turn. */
  private turnUsers = new Set<string>();
  /** Where each send() is (preparing, posting, posted, dropped): what a Stop does to it (opencode-stop.ts). */
  private readonly stops = new StopControl();
  /** The Stop mark of the running turn (`stops.count` when it began): a turn begun after the last Stop has the current count. */
  private turnStop = 0;
  /** Something of the running turn may have reached OpenCode (a request posted, or the turn found busy there). */
  private turnPosted = true;
  /** Settles when the prompt requests an earlier Stop left on their way can no longer start a turn in OpenCode: a new prompt waits for it. */
  private stale: Promise<void> | undefined;
  /**
   * Set from a Stop that left prompt requests on their way until they can no longer start a turn in OpenCode. While the stopped turn no
   * longer shows here (`hiding()`), OpenCode's events of the session belong to a stopped prompt that reached it late: they are not shown,
   * `busy` and `idle` report them to cleanStale().
   */
  private quiet: { busy: () => void; idle: () => void } | undefined;
  /** The model call is being retried (a `model_retry` part is set), undefined when not. */
  private retrying: Retry | undefined;
  /** The last retry attempt of the turn: a failing turn says OpenCode gave up after that many retries. */
  private lastAttempt = 0;
  /** Counts the `session.status` events seen: a read of the status that a live one overtook is not applied. */
  private statusEvents = 0;
  /** An id of the running turn, kept after it ended: an error after idle belongs to it (and a notice of the turn has an id of its own). */
  private turnKey = ascending("msg");
  /** The last assistant message of the running turn (its id is the id of the turn's error notice, as at a restore) and its model. */
  private turnAssistant: { id: string; model?: string } | undefined;
  /** The errors the turn showed (`errorKey`): OpenCode 1.19.5 sends a model-not-found error twice. */
  private errorKeys = new Set<string>();
  /** Running inline tasks (GH-734) by child session id: `ui` = the child's parts show under the parent's call. */
  private readonly inlines = new Map<string, InlineRun1>();
  /** The `inline_task` calls an inline run already took. */
  private readonly inlineClaimed = new Set<string>();
  /** Inline runs that have no call yet (looking for it, or waiting for its event): a lone one may take any running call, else only an equal-input one. */
  private readonly inlineWaiting = new Set<symbol>();
  /** Stop per running inline call id (the card's Stop agent): ends the run as stopped. */
  private readonly inlineStops = new Map<string, () => void>();
  /** Running background inline runs (GH-1075) by task id. */
  private readonly bgInline = new Map<string, BgInline1>();
  /** Background runs that ended (the last INLINE_ENDED_KEEP, for `inline_task_output`). */
  private readonly endedInline = new Map<string, { title: string; result: InlineResult; steps: string[]; at: number }>();
  /** End notices waiting for the turn to end (a stopped one: `turn` false, held for the next prompt). */
  private notices: { turn: boolean; content: string }[] = [];
  /** Stopped notices (and orphans after a restore) that go with the next prompt as hidden parts: the model learns them without a turn of their own. */
  private held: string[] = [];

  constructor(
    private readonly engine: OpenCodeEngineImpl,
    private readonly session: Session,
    private readonly opts: SessionOpts,
    private readonly history?: OpenCodeHistory,
  ) {
    this.model = opts.model ?? "default";
    // A restored session without a saved mode has the one of its last block in OpenCode (bypass only when the daemon allows it); without a block it ran under OpenCode's config (GH-705).
    const marked = history && modeOf(history.permission);
    const mode = opts.permissionMode ?? (!marked ? "config" : OPENCODE_MODES.includes(marked) && (marked !== "bypassPermissions" || opts.allowBypass) ? marked : "default");
    // Plan is the plan agent (GH-684): a saved, restored or requested plan mode opens as agent `plan` with the default permission mode.
    this.permissionMode = mode === "plan" ? "default" : mode;
    if (mode === "plan") {
      this.chosen = "plan";
      this.chosenAt = Date.now();
    }
    this.effort = opts.effort ?? "default";
    // A new session got its block with `POST /session` (the plan agent for a plan start, else build); a legacy plan block has no agent marker.
    this.written = history ? modeOf(history.permission) : this.permissionMode;
    this.auto.snapshot(); // the project instructions the classifier sees are those of the session start (GH-1208)
    this.writtenAgent = history ? agentOf(history.permission) : (engine.createdAs(session.id) ?? this.chosen ?? "build");
    this.always = history ? alwaysOf(history.permission) : [];
    this.revertAt = history?.revert;
    this.writtenMcp = new Set(
      history
        ? MCP_KEYS.filter((k) => {
            const block = lastBlock(history.permission);
            if (k === "orchestration") return block.some((r) => r.permission === `${mcpName(session.id)}_*` && r.action === "allow");
            // A block from before a tool came: the wildcard deny would hold for it until the mode changes.
            const tools = k === DAEMON_SERVER ? this.opts.daemonMcp?.openCodeRules(mcpName(session.id, k), "ask") : undefined;
            return block.some((r) => r.permission.startsWith(`${mcpName(session.id, k)}_`)) && (tools ?? []).every((t) => block.some((r) => r.permission === t.permission));
          })
        : [],
    );
  }

  private get server() {
    return this.engine.server;
  }
  private get id() {
    return this.session.id;
  }
  private get cwd() {
    return this.session.cwd;
  }
  owns = (sessionId: string) => sessionId === this.id || this.mapper.isChild(sessionId) || this.inlines.has(sessionId);

  begin() {
    this.engine.add(this);
    void this.emitCommands();
    void this.emitAgents();
    void this.attach();
    if (!this.history) return;
    this.apply(this.history);
    this.endOrphans();
    this.session.setState(this.history.busy ? "running" : "idle");
    if (this.history.busy) (this.turnAt = Date.now(), this.turnKey = ascending("msg"), this.openTurnEnd(), this.noteLastUser(this.history.messages));
    this.setRetry(this.history.retry);
    this.requests(this.history);
    // Events between the history read and the stream connecting are lost: read again once it is open.
    void this.server.streamReady().then(() => this.resync());
  }

  /** Emits stored history (also after a stream reconnect: part ids are stable, a re-emit replaces). */
  private apply(h: OpenCodeHistory) {
    // A revert or unrevert missed as an event (stream drop): parts of an unrevert are re-emitted below, a revert drops them.
    if (h.revert !== this.revertAt && (this.revertAt = h.revert)) this.session.emit({ type: "rewind", id: randomUUID(), userMessageId: h.revert! });
    for (const part of openCodeParts(h.messages, h.children, this.mapper, h.forks, h.inlines)) this.session.emit(part);
    for (const m of h.messages) this.noteUsage(m.info);
    void this.emitUsage();
  }

  private async emitCommands() {
    const raw = await this.engine.serverCommands(this.cwd).catch(() => undefined);
    if (!raw) return;
    // /compact, /undo and /redo are ours: with arguments they are a plain prompt, never a server command. /visualize is ours too unless the server lists one.
    this.commandNames = new Set(raw.map((c) => c.name).filter((n) => !LOCAL_NAMES.includes(n)));
    this.session.emit({ type: "commands", id: "commands", commands: withVisualize(raw, !!this.engine.visualizeOn?.()) });
  }

  /** The `agents` part; `failed: true` when OpenCode did not answer (the web offers a retry, which calls this again). Never waits for the caller. */
  refreshAgents = async () => {
    const both = await this.engine.agentSets(this.cwd).catch(() => undefined);
    if (!both) return void this.session.emit({ type: "agents", id: "agents", agents: [], failed: true });
    const info = ({ name, description }: OpenCodeAgent) => ({ name, ...(description && { description }) });
    this.session.emit({ type: "agents", id: "agents", agents: both.primary.map(info), subagents: both.subagents.map(info) });
  };
  private emitAgents = () => this.refreshAgents();

  private noteUsage(info: OpenCodeMessage["info"]) {
    if (info.role === "assistant" && info.time?.completed && info.tokens && info.providerID && info.modelID) this.usage = { tokens: info.tokens, providerID: info.providerID, modelID: info.modelID };
  }

  /** The `context_usage` part from the last completed assistant message; none while the window of its model is unknown. */
  private async emitUsage() {
    const u = this.usage;
    const max = u && (await this.engine.contextLimit(u.providerID, u.modelID, this.cwd));
    if (!u || !max) return;
    const used = u.tokens.input + u.tokens.output + u.tokens.reasoning + u.tokens.cache.read + u.tokens.cache.write;
    this.session.emit({ type: "context_usage", id: "context_usage", usage: { totalTokens: used, maxTokens: max, percentage: Math.round((used / max) * 100), categories: [{ name: "Used", tokens: used, kind: "used" }, { name: "Free", tokens: Math.max(max - used, 0), kind: "free" }] } });
  }

  /** Asks again what OpenCode still waits for (permissions and questions of this session and its subagents); settles what it no longer lists. */
  private requests(h: OpenCodeHistory) {
    const live = new Set<string>();
    for (const p of h.permissions) if (this.owns(p.sessionID)) (live.add(p.id), this.askPermission(p));
    for (const q of h.questions) if (this.owns(q.sessionID)) (live.add(q.id), this.askQuestion(q));
    for (const id of [...this.reqs.keys()]) if (!live.has(id)) this.session.pendingRequest(id) ? this.session.cancel(id, ANSWERED) : this.dropAuto(id);
  }

  resync(): Promise<void> {
    const seen = this.statusEvents;
    return (this.resyncing ??= loadOpenCodeHistory(this.server, this.id, this.cwd, this.engine.forksOf?.(this.id), this.engine.inlinesOf?.(this.id))
      .then((h) => {
        this.apply(h);
        // A status event that came while the read ran is newer than the read.
        if (seen === this.statusEvents) this.setRetry(h.retry);
        void this.emitCommands();
        void this.emitAgents();
        this.requests(h);
        const state = this.session.currentState();
        if (h.busy && state === "idle" && !this.hiding()) (this.beginTurn(), this.noteLastUser(h.messages), this.session.setState("running"));
        // A prompt just sent may not be busy in OpenCode yet.
        else if (!h.busy && state === "running" && Date.now() - this.sentAt > 3000) this.finish();
      })
      .catch(() => {})
      .finally(() => (this.resyncing = undefined)));
  }

  settings(): SessionSettings {
    return { model: this.model, permissionMode: this.permissionMode, effort: this.effort, agent: this.agentNow() };
  }
  private changed(...fields: (keyof SessionSettings)[]) {
    this.opts.onSettings?.(this.settings(), this.id, fields);
  }
  private notice(id: string, text: string) {
    this.session.emit({ type: "notice", id: `${this.id}:${id}`, level: "warning", text });
  }
  /** A warning of its own: a notice id is reused only to update the same warning, so each occurrence has one (a second one must not rewrite the first in an older turn). */
  private occurrence(kind: string, text: string, key = ascending("msg")) {
    this.notice(`${kind}:${key}`, text);
  }

  /** Sets the retry state of the model call (the `model_retry` head part); only a change is emitted. */
  private setRetry(r: Retry | undefined) {
    const was = this.retrying;
    if (!r && !was) return;
    if (r && was && r.attempt === was.attempt && r.message === was.message && r.next === was.next && r.action?.link === was.action?.link && r.action?.label === was.action?.label) return;
    this.retrying = r;
    if (r) this.lastAttempt = r.attempt;
    this.session.emit({ type: "model_retry", id: "model_retry", retry: r ?? null });
  }

  async setModel(model: string) {
    this.model = model;
    this.session.emit({ type: "session_model", id: "session_model", model });
    this.changed("model");
  }
  /** The model the session runs on, as `provider/model`: its own, else the last assistant message's, else OpenCode's default; undefined when none is known. */
  private async ownModel(): Promise<string | undefined> {
    if (this.model !== "default" && this.model.includes("/")) return this.model;
    if (this.turnAssistant?.model) return this.turnAssistant.model;
    if (this.usage) return `${this.usage.providerID}/${this.usage.modelID}`;
    const d = await this.engine.defaultModel(this.cwd);
    return d && `${d.providerID}/${d.modelID}`;
  }
  /** Ask `id` was settled elsewhere or its turn stopped: a classifier run in flight for it is dropped. */
  private dropAuto(id: string) {
    if (this.hold.drop(id)) return (this.reqs.delete(id), true);
    if (this.inputAwaited.has(id)) return this.reqs.delete(id);
    const run = this.autoRuns.get(id);
    if (!run) return false;
    const sessionId = this.reqs.get(id)?.sessionId;
    run.abort();
    this.autoRuns.delete(id);
    this.reqs.delete(id);
    if (sessionId) void this.releaseHeld(sessionId); // a sibling gone: held blocks of its session may go
    return true;
  }
  async setPermissionMode(mode: PermissionMode) {
    if (mode === "plan") return this.setAgent("plan");
    if (!this.session.info().permissionModes.includes(mode)) throw new Error(`permission mode ${mode} is not enabled`);
    await this.writeBlock(mode);
    if (mode === "auto") this.auto.reset();
    this.permissionMode = mode;
    this.session.emit({ type: "session_permission_mode", id: "session_permission_mode", mode });
    this.changed("permissionMode");
  }
  /** Allow and retry is Claude's: OpenCode's auto mode denies calls but has no retry (capability `deniedRetry`). */
  allowDenied(_toolUseId: string): string | undefined {
    throw new DeniedRetryError("unsupported", gapReason(OPENCODE_SUPPORT.deniedRetry)!);
  }
  alwaysAllowDenied(_toolUseId: string, _scope: "session" | "local"): Promise<string | undefined> {
    throw new DeniedRetryError("unsupported", gapReason(OPENCODE_SUPPORT.deniedRetry)!);
  }

  async setEffort(effort: Effort) {
    this.effort = effort;
    this.session.emit({ type: "session_effort", id: "session_effort", effort });
    this.changed("effort");
  }

  /** Applies from the next prompt: the block gets the agent's denials; `agent` must be a primary agent of OpenCode here. */
  async setAgent(agent: string) {
    const list = primaryAgents(await this.engine.agents(this.cwd));
    if (!list.some((a) => a.name === agent)) throw new Error(`unknown agent ${agent}. OpenCode agents here: ${list.map((a) => a.name).join(", ")}`);
    await this.writeBlock(this.permissionMode, agent);
    this.chosen = agent;
    this.chosenAt = Date.now();
    this.session.emit({ type: "session_agent", id: "session_agent", agent });
    this.changed("agent", "permissionMode"); // a saved legacy `plan` mode must not win over the agent at the next restore
  }

  private async agentPermission(agent: string) {
    return (await this.engine.agents(this.cwd)).find((a) => a.name === agent)?.permission ?? [];
  }
  private readOnly = () => !!this.opts.disallowedTools?.(this.id)?.some((t) => ASIDE_NO_EDIT.includes(t));

  /** The agent prompts run as. `opts.agent` (the worker link) is read lazily: orchestration writes it after the session is created. */
  private agentName = async () => this.chosen ?? this.opts.agent?.(this.id) ?? (await this.engine.defaultAgent(this.cwd));
  /** `agentName` without waiting: the default agent as last read (`build` before the first read). */
  private agentNow = () => this.chosen ?? this.opts.agent?.(this.id) ?? this.engine.defaultAgentKnown(this.cwd);

  /** Writes a block for `mode` and `agent` (the agent's denials come from `GET /agent`). */
  private async writeBlock(mode: PermissionMode, agent?: string) {
    agent ??= await this.agentName();
    const mcp = new Set(this.mcpOn);
    const own = await this.agentPermission(agent);
    // The claude-ui tools that ask follow the mode's bash action (`config` too: OpenCode would allow an MCP tool by default).
    const daemon = mcp.has(DAEMON_SERVER) ? this.opts.daemonMcp?.openCodeRules(mcpName(this.id, DAEMON_SERVER), mode === "bypassPermissions" ? "allow" : mode === "dontAsk" ? "deny" : "ask") : undefined;
    const assistant = mcp.has(ASSISTANT_SERVER) ? this.opts.assistantMcp?.openCodeRules(mcpName(this.id, ASSISTANT_SERVER), mode === "bypassPermissions" ? "allow" : mode === "dontAsk" ? "deny" : "ask") : undefined;
    // shortcut: a config block copies the agent's rules as GET /agent gave them (cached 60 s), so later opencode.json edits reach this session after the next block write; upgrade: track whether the session ruleset has anything to undo.
    const permission = modeBlock(mode, this.always, denialsOf(own), { agent, readOnly: this.readOnly(), ...(mcp.has("orchestration") && { mcp: mcpName(this.id) }), ...(daemon && { daemon }), ...(assistant && { assistant }), ...(mode === "config" && { config: own }), ...(mode === "dontAsk" && { agentAsks: own.filter((a) => a.action === "ask") }) });
    await this.server.request(`/session/${this.id}`, { method: "PATCH", directory: this.cwd, body: { permission } });
    this.written = mode;
    this.writtenAgent = agent;
    this.writtenMcp = mcp;
  }

  /**
   * Attaches this session's orchestration MCP server to OpenCode (its folder's instance) unless it is connected: at begin and before each
   * prompt, so a restart or dispose of OpenCode (which drops it) is repaired by the next prompt. Only while orchestration is on and the
   * session is no unkept Aside; `mcpServers` binds the tools to this session, as at a Claude query start.
   */
  private attach(): Promise<void> {
    let attaching: McpServerKey = "orchestration";
    return (this.attaching ??= (async () => {
      await this.released;
      const route = this.engine.mcp;
      const url = route?.url();
      const keys = url ? mcpKeys(this.opts, this.id) : [];
      this.mcpOn = new Set(keys);
      if (!keys.length) return;
      // These wait for OpenCode's MCP load of the folder: never cut off (see brokenState); a folder whose load was cut off earlier is reloaded.
      const read = () => this.server.request<Record<string, { status: string }>>("/mcp", { directory: this.cwd, timeoutMs: 0 });
      const status = await read().catch(async (err) => (brokenState(err) && (await this.engine.repairFolder(this.cwd)) ? read() : Promise.reject(err)));
      for (const key of keys) {
        attaching = key;
        const name = mcpName(this.id, key);
        this.engine.attached.add(name);
        if (status[name]?.status === "connected") continue;
        const timeout = mcpTimeoutMs(key, this.opts);
        const config = { type: "remote", url, headers: { authorization: `Bearer ${route!.token(this.id, key)}` }, oauth: false, timeout };
        await this.server.request("/mcp", { method: "POST", directory: this.cwd, timeoutMs: 0, body: { name, config } });
      }
    })()
      .catch((err) => this.occurrence("mcp_failed", `Could not attach the ${attaching} tools to OpenCode: ${(err as Error).message}`))
      .finally(() => (this.attaching = undefined)));
  }

  prompt(text: string, images: string[] = []): string | undefined {
    if (!images.length && /^\/(clear|new|reset)$/.test(text.trim())) {
      // Nothing is posted to OpenCode; the reply waits for the hand-over (the spinner of the web client).
      this.localRun = this.clearing ??= this.startOver().finally(() => (this.clearing = undefined));
      return undefined;
    }
    // The heir is being made: a turn here would run on a session the tabs are about to leave.
    if (this.clearing) return void ((this.localRun = undefined), this.notice(`local:${ascending("msg")}`, "Starting a new session; send again in a moment"));
    const autoCmd = !images.length ? matchAutoModeCommand(text) : undefined;
    if (autoCmd) return void ((this.localRun = undefined), void this.runAutoMode(text, autoCmd));
    const typed = !images.length ? /^\/(compact|summarize|undo|redo)$/.exec(text.trim())?.[1] : undefined;
    // `/summarize` is OpenCode's own name of `/compact`.
    const local = typed === "summarize" ? "compact" : typed;
    if (local) {
      // Only /undo is awaited by its reply (the undone prompt goes back to the box); /compact and /redo run on their own.
      const run = this.runLocal(local as "compact" | "undo" | "redo");
      this.localRun = local === "undo" ? run : undefined;
      void run;
      return undefined;
    }
    // Stop was pressed and the aborted turn still runs: a joining prompt would be lost with the loop, so it starts the next turn when this one has ended.
    const afterStop = this.stopped && this.session.currentState() !== "idle";
    const messageID = ascending("msg");
    this.mapper.own.add(messageID);
    this.revertAt = undefined;
    this.session.emit({ type: "user_text", id: messageID, text, images, at: Date.now() });
    const stops = this.stops.count;
    // Peer text that waited here starts no turn after another Stop (docs/spec.md "Peer links").
    const start = () => (isPeerText(text) && this.stops.count !== stops ? undefined : this.start(messageID, text, images));
    if (!afterStop) start();
    else void Promise.race([this.turnEnd?.done, new Promise((r) => setTimeout(r, TURN_END_WAIT_MS))]).then(start);
    return messageID;
  }

  private localRun?: Promise<{ text: string; images: string[] } | undefined>;
  private clearing?: Promise<undefined>;
  private startOver = (): Promise<undefined> => (this.stopBackground(), clearSession(this.session, this.opts, this.settings(), this.engine.createHeir, (text) => this.notice(`local:${ascending("msg")}`, text), () => this.releaseTools())).then(() => undefined);
  /** The disconnect of the tools after a /clear: the next attach waits for it. */
  private released: Promise<unknown> | undefined;
  /**
   * After a /clear the orchestration binding of this session's live tools server went to the heir. The connection leaves OpenCode and its route is dropped:
   * the next attach connects again with a token and a binding of this session's own (else its tools would act for the heir).
   */
  private releaseTools() {
    this.engine.mcp?.drop(this.id);
    const keys = [...this.mcpOn];
    this.mcpOn = new Set();
    if (!keys.length || !this.server.running()) return;
    this.released = Promise.all(keys.map((key) => this.server.request(`/mcp/${mcpName(this.id, key)}/disconnect`, { method: "POST", directory: this.cwd, timeoutMs: 0 }).catch(() => {}))).finally(() => (this.released = undefined));
  }
  /** The run of the `/undo` just taken by prompt(): its undone prompt (no draft when nothing was undone). */
  localDraft = () => this.localRun ?? Promise.resolve(undefined);

  /** `/compact`, `/undo` and `/redo` (nothing is echoed): only while idle; a running turn is not steered with them. `/undo` returns the prompt it took back. */
  private async runLocal(cmd: "compact" | "undo" | "redo"): Promise<{ text: string; images: string[] } | undefined> {
    const say = (text: string) => this.notice(`local:${ascending("msg")}`, text);
    if (this.session.currentState() !== "idle" || this.session.pendingCount()) return void say("Stop the turn first");
    try {
      if (cmd === "compact") return void (await this.compact(say));
      // User messages that show in the timeline (not a shell run's or a compaction's).
      const all = await this.server.request<OpenCodeMessage[]>(`/session/${this.id}/message`, { directory: this.cwd });
      const shown = (m: OpenCodeMessage) => m.info.role === "user" && m.parts.some((p) => (p.type === "text" && !p.synthetic && !p.ignored) || (p.type === "file" && p.mime?.startsWith("image/")));
      const at = this.revertAt ? all.findIndex((m) => m.info.id === this.revertAt) : -1;
      if (cmd === "undo") {
        const target = all.slice(0, at < 0 ? all.length : at).filter(shown).at(-1);
        if (!target) return void say("Nothing to undo");
        await this.rewind(target.info.id, (await this.previewRewind(target.info.id)).modes![0]!);
        // The same join as the user_text part of this message (opencode-parts.ts).
        const text = target.parts.filter((p) => p.type === "text" && !p.synthetic && !p.ignored).map((p) => p.text ?? "").join("\n");
        const images = target.parts.filter((p) => p.type === "file" && p.mime?.startsWith("image/") && p.url).map((p) => p.url!);
        return { text, images };
      }
      if (at < 0) return void say("Nothing to redo");
      const next = all.slice(at + 1).find(shown);
      // The newest undone message is redone: the revert point goes away; else it moves to the next undone one.
      if (!next) return void (await this.server.request(`/session/${this.id}/unrevert`, { method: "POST", directory: this.cwd }));
      const before = this.revertAt;
      this.revertAt = next.info.id; // the session.updated of this revert is not an external one
      await this.server.request(`/session/${this.id}/revert`, { method: "POST", directory: this.cwd, body: { messageID: next.info.id } }).catch((err) => ((this.revertAt = before), Promise.reject(err)));
      await this.resync(); // the messages between the old and the new revert point come back
    } catch (err) {
      say(`/${cmd} failed: ${(err as Error).message}`);
    }
  }

  /** The `/auto-mode-eval` run in flight (Stop cancels it). */
  private autoCmd?: AbortController;
  /** `/auto-mode-eval` and `/auto-mode-improve` (GH-1205): only while idle. The typed text is the user message, the report the hidden directive of its turn. */
  private async runAutoMode(text: string, cmd: AutoModeCommand) {
    const noticeId = `auto-mode:${ascending("msg")}`;
    const say = (t: string) => this.notice(noticeId, t);
    const progress = (t: string) => this.session.emit({ type: "notice", id: `${this.id}:${noticeId}`, level: "notice", text: t });
    if (this.session.currentState() !== "idle" || this.session.pendingCount() || this.autoCmd) return void say("Stop the turn first");
    const ac = new AbortController();
    this.autoCmd = ac;
    try {
      const r = await runAutoModeCommand(cmd, {
        project: this.session.cwd,
        logOn: () => decisionLogOn(() => this.engine.autoLogSettings?.() ?? {}),
        read: () => readDecisionLog(logDir()),
        options: () => this.engine.autoOptions?.() ?? DEFAULT_OPTIONS,
        policyPrompt: () => buildPolicyPrompt(this.engine.autoOptions?.() ?? DEFAULT_OPTIONS),
        model: async () => this.engine.autoModel?.() || this.ownModel(),
        oneShot: (o) => (this.engine.oneShot ? this.engine.oneShot(o) : Promise.reject(new Error("no classifier call on this OpenCode"))),
        cwd: classifierDir,
        progress,
        signal: ac.signal,
      });
      if (ac.signal.aborted) return void say("Auto mode eval cancelled");
      if ("notice" in r) return void say(r.notice);
      // A turn of its own: the typed text, the report as a hidden part.
      const messageID = ascending("msg");
      this.mapper.own.add(messageID);
      this.revertAt = undefined;
      this.session.emit({ type: "user_text", id: messageID, text, images: [], at: Date.now() });
      this.directives.set(messageID, r.directive);
      this.start(messageID, text, []);
    } catch (err) {
      say(`/auto-mode-${cmd.name} failed: ${(err as Error).message}`);
    } finally {
      if (this.autoCmd === ac) this.autoCmd = undefined;
    }
  }
  /** Hidden directives of prompts of ours by message id (taken by send()). */
  private readonly directives = new Map<string, string>();

  /** `/compact`: OpenCode summarizes the conversation (a turn: the compaction marker, the summary as an assistant message). */
  private async compact(say: (text: string) => void) {
    const [providerID, ...rest] = this.model.split("/");
    const picked = this.model !== "default" && rest.length ? { providerID: providerID!, modelID: rest.join("/") } : (this.usage ?? (await this.engine.defaultModel(this.cwd)));
    if (!picked) return say("Choose a model first");
    this.revertAt = undefined; // the summary removes the cut messages
    this.stopped = false;
    this.sentAt = Infinity;
    this.beginTurn();
    this.session.setState("running");
    if (!(await this.afterStale())) return;
    this.server
      .request(`/session/${this.id}/summarize`, { method: "POST", directory: this.cwd, timeoutMs: 0, body: { providerID: picked.providerID, modelID: picked.modelID } })
      .then(
        () => (this.sentAt = Date.now()),
        (err) => {
          this.sentAt = Date.now();
          say(`/compact failed: ${(err as Error).message}`);
          this.toIdle();
        },
      );
  }

  /**
   * A turn begun here by a request of its own (bash mode, /compact) waits, as send() does, for the prompt requests an earlier Stop left on
   * their way: while they may start a turn in OpenCode, its events are hidden (quiet). False when a Stop came meanwhile (nothing is posted).
   */
  private async afterStale(): Promise<boolean> {
    const mark = this.stops.count;
    this.turnPosted = false;
    await this.stale;
    if (this.stops.count !== mark) return false;
    this.turnPosted = true;
    return true;
  }

  /** Sends a prompt: it joins the running turn (steering: the model sees it at the next step; the turn still ends at one session.idle) or starts one. */
  private start(messageID: string, text: string, images: string[]) {
    // A prompt that waited TURN_END_WAIT_MS for a stopped turn OpenCode has not ended yet: its own turn (as opencode2-engine.ts), never the stopped one's (afterStop() would reject its asks).
    const steer = this.session.currentState() !== "idle" && this.turnStop >= this.stops.count;
    this.stopped = false;
    if (!steer) {
      this.sentAt = Infinity;
      this.beginTurn();
      this.turnPosted = false;
      this.session.setState("running");
    }
    this.turnUsers.add(messageID);
    const cmd = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text.trim());
    void this.send(messageID, text, images, !steer && cmd && this.commandNames.has(cmd[1]!) ? { name: cmd[1]!, args: cmd[2] ?? "" } : undefined).catch((err) => {
      this.occurrence("prompt_failed", `Could not send the prompt to OpenCode: ${(err as Error).message}`, messageID);
      if (!steer) this.toIdle();
    });
  }

  private async send(messageID: string, text: string, images: string[], command?: { name: string; args: string }, synthetic = false) {
    const hidden = this.directives.get(messageID);
    this.directives.delete(messageID);
    const run = this.stops.begin();
    // Whatever the outcome (POST failure, Stop, command), the turn-end check of a resync may run 3 s later.
    try {
      // Preparing: OpenCode does not know the prompt; a Stop ends each of these waits at once and the prompt is never sent (interrupt() ends the turn).
      // Events of the turn must find the stream open; the attach waits for OpenCode's MCP load (30-300 s) and is never cancelled (see brokenState);
      // prompts an earlier Stop left on their way must not start a turn this prompt would join.
      if (!(await run.prepare(Promise.all([this.server.streamReady(), this.attach(), this.stale])))) return;
      // A block of a mode or agent the session was restored with (or the first one) goes in before the turn.
      let agent = await this.agentName();
      if ((this.written !== this.permissionMode || this.writtenAgent !== agent || !sameKeys(this.writtenMcp, this.mcpOn)) && !(await run.prepare(this.writeBlock(this.permissionMode)))) return;
      // An agent the config no longer has: this prompt runs as build (the chosen agent stays, it may come back). The list is cached per folder.
      const known = this.engine.agents(this.cwd);
      if (!(await run.prepare(known))) return;
      const chosen = agent;
      if (!primaryAgents(await known).some((a) => a.name === agent)) {
        agent = await this.engine.defaultAgent(this.cwd);
        this.notice("agent_missing", `OpenCode has no agent ${chosen} here any more; this prompt runs as ${agent}`);
      }
      const levels = this.effort !== "default" ? this.engine.effortLevels(this.model, this.cwd) : Promise.resolve([] as EffortLevel[]);
      if (!(await run.prepare(levels))) return;
      // A model switch can leave an effort the new model lacks: then no variant (the web offers only listed levels).
      const variant = this.effort !== "default" && (await levels).includes(this.effort as EffortLevel) ? { variant: this.effort } : {};
      const [providerID, ...rest] = this.model.split("/");
      this.turnPosted = true;
      const stops = this.stops.count;
      // A failure after a Stop is no failed prompt: the Stop ended the turn.
      const unlessStopped = (err: unknown) => (this.stops.count !== stops ? undefined : Promise.reject(err));
      if (command) {
        // The turn runs inside this request: no timeout.
        await run
          .post(
            this.server.request(`/session/${this.id}/command`, {
              method: "POST",
              directory: this.cwd,
              timeoutMs: 0,
              body: { messageID, command: command.name, arguments: command.args, agent, ...variant, ...(this.model !== "default" && { model: this.model }), parts: images.map((url) => ({ type: "file", mime: dataUrlMime(url), url, filename: "image" })) },
            }),
          )
          .catch(unlessStopped);
        return;
      }
      // `@<subagent>` tokens of a plain prompt (not a `/visualize` directive): an agent part each, after the text; the session's agent stays.
      const mentioned = synthetic || text.trimStart().startsWith("/") ? [] : agentMentions(text, subagents(await known).map((a) => a.name));
      const parts: Record<string, unknown>[] = [
        // Held end notices of background inline runs (GH-1075): hidden parts before the prompt; the model learns them with it.
        ...this.held.splice(0).map((t) => ({ id: ascending("prt"), type: "text", text: t, synthetic: true })),
        ...(text ? [{ id: ascending("prt"), type: "text", text, ...(synthetic && { synthetic: true }) }] : []),
        ...mentioned.map((m) => ({ id: ascending("prt"), type: "agent", name: m.name, source: { value: m.value, start: m.start, end: m.end } })),
        ...images.map((url) => ({ type: "file", mime: dataUrlMime(url), url, filename: "image" })),
      ];
      // No caller timeout: a slow answer (a cold folder) is not a failed prompt; the turn runs whatever the answer's delay.
      // A Stop meanwhile leaves this wait as it is: OpenCode may run the turn already (interrupt() tells by its status).
      const viz0 = visualizeSystem(this.opts.visualizePlugin?.(), "opencode"); // per prompt: the setting applies from the next one
      // The Assistant's notes (docs/spec.md "Assistant"): Claude gets them from a hook, OpenCode in the message's system text.
      const notes = this.opts.promptContext?.(this.id)?.();
      const system = [markdownStyleSystem(this.opts.markdownStylePlugin?.()), viz0, notes].filter(Boolean).join("\n\n") || undefined;
      // `/visualize [what]` while on (and no server command of that name): the typed text plus a hidden directive part (synthetic: the history shows the typed text only).
      const viz = viz0 && !this.commandNames.has("visualize") ? /^\/visualize(?:\s+([\s\S]*))?$/.exec(text.trim()) : null;
      if (viz && !synthetic) parts.push({ id: ascending("prt"), type: "text", text: viz[1]?.trim() ? `Answer this with a visualize fence: ${viz[1].trim()}` : "Draw your last answer, or the current topic, as a visualize fence.", synthetic: true });
      if (hidden) parts.push({ id: ascending("prt"), type: "text", text: hidden, synthetic: true });
      await run
        .post(
          this.server.request(`/session/${this.id}/prompt_async`, {
            method: "POST",
            directory: this.cwd,
            timeoutMs: 0,
            body: { messageID, parts, agent, ...(system && { system }), ...variant, ...(this.model !== "default" && rest.length && { model: { providerID, modelID: rest.join("/") } }) },
          }),
        )
        .catch(unlessStopped);
    } finally {
      run.end();
      this.sentAt = Date.now();
    }
  }

  /** A turn is running (started here, found busy at a restore or resync): `turnEnd` settles when it goes idle. */
  private openTurnEnd() {
    if (this.turnEnd) return;
    const end = {} as TurnEnd;
    end.done = new Promise<void>((r) => (end.resolve = r));
    this.turnEnd = end;
  }

  private beginTurn() {
    this.turnEnd = undefined;
    this.openTurnEnd();
    this.turnStop = this.stops.count;
    this.turnPosted = true;
    this.turnAt = Date.now();
    this.aborted = false;
    this.failed = false;
    this.limit = undefined;
    this.selfAbort = undefined;
    this.turnKey = ascending("msg");
    this.turnAssistant = undefined;
    this.errorKeys = new Set();
    this.lastAttempt = 0;
    this.turnUsers = new Set();
    this.mapper.resetTurn();
  }

  /** An assistant message answers a user message of the running turn (a message without a parent cannot be placed: taken as this turn's). */
  private ofTurn(info: OpenCodeMessage["info"]) {
    return !info.parentID || this.turnUsers.has(info.parentID);
  }

  /** A turn found running (restore, resync): its user message is the last one stored. */
  private noteLastUser(messages: OpenCodeMessage[]) {
    const user = [...messages].reverse().find((m) => m.info.role === "user");
    if (user) this.turnUsers.add(user.info.id);
  }

  /** The turn ended (session idle): its result, then idle. */
  private finish() {
    if (this.session.currentState() === "idle") return;
    const { usage, cost } = this.mapper.turn();
    const shell = this.shellRun;
    this.shellRun = false;
    // A Stop hit this turn and OpenCode ended it without an abort error (it sends none while it waits to retry): the Stop's one marker, no result.
    if (this.turnStop < this.stops.count && !this.aborted) (this.aborted = true, this.session.emit({ type: "turn_interrupted", id: `interrupted:${ascending("msg")}` }));
    if (!this.aborted && !shell) this.session.emit({ type: "turn_result", id: `turn:${ascending("msg")}`, durationMs: Date.now() - this.turnAt, ...(cost > 0 && { costUsd: cost }), usage, isError: this.failed });
    this.toIdle();
    const limit = this.limit;
    this.limit = undefined;
    // After idle, like claude-engine: the queue hold of onLimitStop lands before the queue's deferred kick. Never for a stopped turn.
    if (limit && !this.aborted) this.opts.onLimitStop?.(this.id, limit.resetsAt, true);
    else this.opts.onTurnEnded?.(this.id);
    void this.emitUsage();
    if (this.selfAbort) void this.explainAbort(this.selfAbort);
    void this.engine.folderIdle(this.cwd);
    // End notices of background inline runs that came during the turn (GH-1075).
    this.flushNotices();
  }

  /** After a turn OpenCode aborted on its own: a broken MCP state of the folder (499) is repaired and the notice says so. */
  private async explainAbort(messageID: string) {
    const broken = await this.server.request("/mcp", { directory: this.cwd, timeoutMs: 0 }).then(() => false, brokenState);
    if (!broken) return;
    const fixed = await this.engine.repairFolder(this.cwd);
    this.notice(`aborted:${messageID}`, `${SELF_ABORT} ${fixed ? MCP_RELOADED : MCP_BROKEN_BUSY}`);
    // A turn still runs in the folder: the folder is reloaded when a turn of ours there ends (finish()), and the notice then says so.
    if (!fixed) this.engine.reloadWhenIdle(this.cwd, (how) => this.notice(`aborted:${messageID}`, `${SELF_ABORT} ${how === "reloaded" ? MCP_RELOADED : MCP_HEALTHY}`));
  }

  /** The turn is over: idle, and a prompt waiting for the end of an aborted turn goes on. */
  private toIdle() {
    this.setRetry(undefined);
    this.session.setState("idle");
    this.turnEnd?.resolve();
    this.turnEnd = undefined;
  }

  /**
   * Stop. Each send() of the turn is handled by its phase (opencode-stop.ts); the turn then ends where it really ends:
   * - nothing of the turn reached OpenCode (every send was preparing): it ends here at once, one interrupted marker;
   * - else OpenCode's abort ends it: a running turn with its events (session.error, session.idle -> finish()); OpenCode's status idle after
   *   the abort means it ran nothing (the abort of an idle session sends no event): it ends here;
   * - a prompt request still on its way can reach OpenCode after the abort and start a turn there: `stale` (cleanStale()) aborts that one
   *   without showing it, and a prompt sent after Stop waits for it (never joins it).
   * Until the turn ended, a prompt sent after Stop waits for it (prompt(): `afterStop`).
   */
  /**
   * Inline task (GH-734): a child session of this one runs the prompt on a small model with only the granted tools. Its parts show under the running
   * `inline_task` call; permission asks go to this session's UI (`owns`). Ends at the child's idle, error, a cap (turns, output tokens, time) or `hooks.signal`.
   */
  readonly inlineBackground = true;
  inlineTask = (spec: InlineSpec, hooks: InlineHooks): Promise<InlineResult> => {
    if (!hooks.background) return this.runInline(spec, hooks);
    // Background (GH-1075): the call already returned its placeholder; the end updates the card and sends the notice.
    const taskId = hooks.taskId;
    if (!taskId) return Promise.reject(new ToolError("A background inline task needs its task id."));
    const t0 = Date.now();
    const model = spec.model ?? hooks.settings?.openCodeModel ?? (this.model !== "default" ? this.model : "default");
    const entry: BgInline1 = { title: spec.title, startedAt: t0, model, ac: new AbortController() };
    this.bgInline.set(taskId, entry);
    return this.runInline(spec, { ...hooks, signal: entry.ac.signal }, taskId, entry)
      .catch((e: unknown): InlineResult => ({ status: "error", error: (e as Error).message || String(e), text: "", model, turns: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, filesChanged: [], durationMs: Date.now() - t0 }))
      .then((r) => (this.inlineEnded(taskId, entry, r), r));
  };

  /** A background inline run ended (GH-1075): the card gets the final result at once; the notice waits for the turn unless close or /clear stopped it. */
  private inlineEnded(taskId: string, entry: BgInline1, r: InlineResult) {
    if (entry.stopRequested && r.status !== "stopped" && r.status !== "limit") r = { ...r, status: "stopped" };
    this.bgInline.delete(taskId);
    // Its pending asks are void: nobody runs the call any more.
    if (entry.childId) for (const [id, q] of [...this.reqs]) if (q.sessionId === entry.childId && this.session.pendingRequest(id)) (this.reqs.delete(id), this.session.cancel(id, "The inline task ended"));
    const output = JSON.stringify({ ...r, background: true });
    this.endedInline.set(taskId, { title: entry.title, result: r, steps: entry.col?.stepLines() ?? r.steps ?? [], at: Date.now() });
    while (this.endedInline.size > INLINE_ENDED_KEEP) this.endedInline.delete(this.endedInline.keys().next().value!);
    // A placeholder seen only after the run ended still names its call.
    const callId = entry.callId ?? this.mapper.inlineTaskCall(taskId);
    if (callId) {
      this.mapper.inlineFinal(callId, output);
      this.session.emit({ type: "tool_result", id: `${callId}:result`, toolUseId: callId, output, isError: false });
    }
    if (entry.silent || !this.session.isLive()) return;
    this.notices.push({ turn: r.status !== "stopped", content: inlineNoticeText({ id: taskId, toolUseId: callId ?? taskId, title: entry.title, result: r }) });
    this.flushNotices();
    // Nothing started a turn: clients drop `working`.
    if (this.session.currentState() === "idle") this.session.setState("idle");
  }

  /**
   * Delivers the queued end notices (GH-1075): while a turn runs they wait (finish() calls this again); a stopped one is held for the next prompt; the first other one
   * starts a turn of its own, the next waits for that turn's end.
   */
  private flushNotices() {
    while (this.notices.length && this.takesQueued()) {
      const n = this.notices.shift()!;
      if (!n.turn) this.held.push(n.content);
      else return this.startNotice(n.content);
    }
  }

  /** A turn that answers an end notice: a prompt of hidden parts only (OpenCode runs a turn for it; the web shows no prompt). */
  private startNotice(text: string) {
    const messageID = ascending("msg");
    this.stopped = false;
    this.sentAt = Infinity;
    this.beginTurn();
    this.turnPosted = false;
    this.session.setState("running");
    this.turnUsers.add(messageID);
    void this.send(messageID, text, [], undefined, true).catch((err) => {
      this.occurrence("prompt_failed", `Could not send the end notice of a background task: ${(err as Error).message}`, messageID);
      this.toIdle();
    });
  }

  /** `inline_task_output` (GH-1075): the progress of a running background run, or the result of one that ended less than an hour ago. */
  inlineOutput(id: string): InlineTaskOutput | undefined {
    const b = this.bgInline.get(id);
    if (b) {
      const c = b.col;
      return { status: "running", title: b.title, model: c?.modelName(b.model) ?? b.model, turns: c?.turns ?? 0, tokens: c?.tokens() ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, durationMs: Date.now() - b.startedAt, steps: c?.stepLines() ?? [] };
    }
    const e = this.endedInline.get(id);
    if (!e) return undefined;
    if (Date.now() - e.at > INLINE_ENDED_KEEP_MS) return this.endedInline.delete(id), undefined;
    const r = e.result;
    return { status: r.status, title: e.title, model: r.model, turns: r.turns, tokens: r.tokens, durationMs: r.durationMs, steps: e.steps, result: r };
  }

  /** `inline_task_stop` (GH-1075): stops a running background run; its stopped notice goes with the next prompt. An ended one reports its status. */
  inlineStop(id: string): { status: string; ended?: true } | undefined {
    const b = this.bgInline.get(id);
    if (b) {
      b.stopRequested = true;
      b.ac.abort();
      return { status: "stopped" };
    }
    const e = this.inlineOutput(id);
    return e && { status: e.status, ended: true };
  }

  /** Close and /clear: every background run stops and its end sends no notice. */
  private stopBackground() {
    this.notices = [];
    for (const b of this.bgInline.values()) {
      b.silent = true;
      b.ac.abort();
    }
  }

  /** Restore: background calls whose placeholder has no end ended with the daemon. Each card ends stopped; the model learns on the next prompt. */
  private endOrphans() {
    // A moved shell without an end ran in a daemon that is gone: stopped (the model is not told: the command's notice never came).
    for (const id of this.mapper.shellOrphans()) if (!this.engine.shells?.isMoved(id)) this.emitAll(this.mapper.shellEnded(id, { stopped: true }));
    for (const o of this.mapper.inlineOrphans((id) => this.bgInline.has(id))) {
      const result = inlineOrphan();
      this.mapper.inlineFinal(o.callId, JSON.stringify(result));
      this.session.emit({ type: "tool_result", id: `${o.callId}:result`, toolUseId: o.callId, output: JSON.stringify(result), isError: false });
      this.held.push(inlineNoticeText({ id: o.taskId, toolUseId: o.callId, title: o.title, result }));
    }
  }

  private runInline = async (spec: InlineSpec, hooks: InlineHooks, taskId?: string, bg?: BgInline1): Promise<InlineResult> => {
    const t0 = Date.now();
    const fallback = this.model !== "default" ? this.model : "default";
    const result = (r: Partial<InlineResult> & Pick<InlineResult, "status">, col?: InlineCollector): InlineResult => ({
      text: "",
      model: col?.modelName(fallback) ?? fallback,
      turns: col?.turns ?? 0,
      tokens: col?.tokens() ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      ...(col && col.cost() > 0 && { costUsd: col.cost() }),
      filesChanged: col?.filesChanged() ?? [],
      durationMs: Date.now() - t0,
      ...r,
    });
    let childId: string | undefined;
    let col: InlineCollector | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    let callId: string | undefined;
    const waiting = Symbol("inline");
    let messageID: string | undefined;
    try {
      this.inlineWaiting.add(waiting);
      // A background run's call has completed with the placeholder that names the task id: matched by it only (two calls with equal input never swap).
      callId = await findCall(() => (taskId ? this.mapper.inlineTaskCall(taskId) : this.mapper.runningCall(INLINE_TOOL, hooks.input, this.inlineClaimed, this.inlineWaiting.size === 1)));
      if (callId) (this.inlineClaimed.add(callId), this.inlineWaiting.delete(waiting));
      if (bg) bg.callId = callId;
      const model = await this.inlineModel(spec, hooks);
      const agent = await this.agentName();
      const own = await this.agentPermission(agent).catch(() => [] as Rule[]);
      // The agent's rules, then the parent's mode, agent denials and "always" rules, applied to the granted tools only: no other tool, so no claude-ui or
      // orchestration tool (no recursion).
      const block = modeBlock(this.permissionMode, this.always, denialsOf(own), { agent, readOnly: this.readOnly(), ...(this.permissionMode === "config" && { config: own }), ...(this.permissionMode === "dontAsk" && { agentAsks: own.filter((a) => a.action === "ask") }) });
      const permission = inlinePermission(spec, [...own, ...block]);
      const row = await this.server.request<{ id: string }>("/session", { method: "POST", directory: this.cwd, timeoutMs: 0, body: { parentID: this.id, title: `Inline: ${spec.title}`.slice(0, 80), permission } });
      childId = row.id;
      const collector = (col = new InlineCollector(childId));
      if (bg) (bg.col = collector, (bg.childId = childId));
      if (callId) (this.mapper.adopt(childId, callId), this.engine.onInline?.(childId, { sessionId: this.id, callId }));
      const outcome = new Promise<{ status: InlineResult["status"]; limit?: InlineResult["limit"]; error?: string }>((resolve) => {
        const end = (o: Parameters<typeof resolve>[0]) => resolve(o);
        const cid = childId!;
        const run: InlineRun1 = {
          ui: !!callId,
          notify: (e) => {
            collector.feed(e);
            const cap = collector.cap(spec.maxTurns);
            if (cap) end({ status: "limit", limit: cap });
            else if (collector.error) end({ status: "error", error: collector.error });
            else if (collector.idle) end({ status: "done" });
          },
          deny: (c) => collector.deny(c),
          ...(hooks.input && { input: hooks.input }),
          ...(taskId && { taskId }),
          early: [],
          attach: (c) => {
            callId = c;
            if (bg) bg.callId = c;
            this.inlineWaiting.delete(waiting);
            run.ui = true;
            this.inlineClaimed.add(c);
            this.mapper.adopt(cid, c);
            if (onAbort) this.inlineStops.set(c, onAbort);
            this.engine.onInline?.(cid, { sessionId: this.id, callId: c });
            for (const e of run.early!.splice(0)) this.replay(e);
          },
        };
        this.inlines.set(cid, run);
        timer = setTimeout(() => end({ status: "limit", limit: "time" }), bg ? INLINE_BACKGROUND_TIMEOUT_MS : INLINE_TIMEOUT_MS);
        onAbort = () => end({ status: "stopped" });
        if (callId) this.inlineStops.set(callId, onAbort);
        if (hooks.signal.aborted) onAbort();
        else hooks.signal.addEventListener("abort", onAbort, { once: true });
      });
      messageID = ascending("msg");
      this.mapper.own.add(messageID);
      await this.server.streamReady();
      await this.server.request(`/session/${childId}/prompt_async`, {
        method: "POST",
        directory: this.cwd,
        timeoutMs: 0,
        body: { messageID, ...(model && { model }), system: INLINE_SYSTEM, parts: [{ id: ascending("prt"), type: "text", text: spec.text }] },
      });
      const end = await outcome;
      if (end.status !== "done" && end.status !== "error") await this.server.request(`/session/${childId}/abort`, { method: "POST", directory: this.cwd }).catch(() => undefined);
      let text = collector.text();
      if (!text && end.status === "done") text = lastAssistantText(await this.server.request<OpenCodeMessage[]>(`/session/${childId}/message`, { directory: this.cwd }).catch(() => []));
      return withDenials(result({ ...end, ...clip(text) }, collector), collector.denials.list());
    } catch (err) {
      return withDenials(result({ status: "error", error: (err as Error).message, ...(col && clip(col.text())) }, col), col?.denials.list() ?? []);
    } finally {
      this.inlineWaiting.delete(waiting);
      if (timer) clearTimeout(timer);
      if (onAbort) hooks.signal.removeEventListener("abort", onAbort);
      if (childId) {
        this.inlines.delete(childId);
        this.mapper.release(childId);
      }
      if (callId) this.inlineStops.delete(callId);
      // A claim stays while its call still runs (a second run must not take it); finished calls are dropped.
      for (const id of this.inlineClaimed) if (!this.mapper.isRunning(id)) this.inlineClaimed.delete(id);
      if (messageID) this.mapper.own.delete(messageID);
    }
  };

  /**
   * Fork run (docs/spec.md "Fork runs"): a fork of this session (OpenCode's own fork route, cut at the running step: `forkAt`) runs the prompt with the
   * history, foreground: the tool call returns when the fork's turn ended. Its parts show under the running `fork` call; permission asks go to this
   * session's UI (`owns`). Ends at the fork's idle or error, a time limit or `hooks.signal`; no turn or token cap (the parent decided to fork).
   */
  forkRun = async (spec: ForkSpec, hooks: InlineHooks): Promise<ForkResult> => {
    const t0 = Date.now();
    const result = (r: Partial<ForkResult> & Pick<ForkResult, "status">, col?: InlineCollector): ForkResult => ({ text: "", filesChanged: col?.filesChanged() ?? [], durationMs: Date.now() - t0, ...r });
    let forkId: string | undefined;
    let col: InlineCollector | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    let callId: string | undefined;
    let messageID: string | undefined;
    let linked = false;
    try {
      callId = await findCall(() => this.mapper.runningFork(hooks.input, this.inlineClaimed));
      if (callId) this.inlineClaimed.add(callId);
      const agent = await this.agentName();
      const own = await this.agentPermission(agent).catch(() => [] as Rule[]);
      // The parent's mode, agent denials and "always" rules; no `task`, and the claude-ui and orchestration tools denied last (an "always" rule of the parent must not allow them again): a fork does not nest.
      const permission = [...modeBlock(this.permissionMode, this.always, denialsOf(own), { agent, readOnly: this.readOnly(), ...(this.permissionMode === "config" && { config: own }), ...(this.permissionMode === "dontAsk" && { agentAsks: own.filter((a) => a.action === "ask") }) }), { permission: "task", pattern: "*", action: "deny" as const }, ...["claude-ui-*", "assistant-*", "orchestration-*"].map((permission) => ({ permission, pattern: "*", action: "deny" as const }))];
      const levels = this.effort !== "default" ? await this.engine.effortLevels(this.model, this.cwd) : [];
      const point = await forkAt(this.server, { id: this.id, cwd: this.cwd }, "A fork");
      if ("unavailable" in point) return result({ status: "error", error: point.unavailable });
      forkId = point.id;
      await this.server.request(`/session/${forkId}`, { method: "PATCH", directory: this.cwd, body: { title: `Fork: ${spec.description}`.slice(0, 80), permission } });
      // Without a call to hang under (or when the PATCH failed) the fork is deleted below instead of kept: it has no link, so it would list as a session without rules.
      if (callId) {
        this.engine.onFork?.(forkId, { sessionId: this.id, callId, prefix: point.prefix });
        linked = true;
        this.mapper.adopt(forkId, callId);
      }
      const collector = (col = new InlineCollector(forkId));
      const outcome = new Promise<{ status: ForkResult["status"]; limit?: ForkResult["limit"]; error?: string }>((resolve) => {
        this.inlines.set(forkId!, {
          ui: !!callId,
          notify: (e) => {
            collector.feed(e);
            if (collector.error) resolve({ status: "error", error: collector.error });
            else if (collector.idle) resolve({ status: "done" });
          },
        });
        timer = setTimeout(() => resolve({ status: "limit", limit: "time" }), INLINE_TIMEOUT_MS);
        onAbort = () => resolve({ status: "stopped" });
        if (callId) this.inlineStops.set(callId, onAbort);
        if (hooks.signal.aborted) onAbort();
        else hooks.signal.addEventListener("abort", onAbort, { once: true });
      });
      messageID = ascending("msg");
      this.mapper.own.add(messageID);
      await this.server.streamReady();
      const [providerID, ...rest] = this.model.split("/");
      // A Stop that came while the fork was made sends no prompt.
      if (!hooks.signal.aborted) await this.server.request(`/session/${forkId}/prompt_async`, {
        method: "POST",
        directory: this.cwd,
        timeoutMs: 0,
        body: { messageID, agent, ...(this.effort !== "default" && levels.includes(this.effort as EffortLevel) && { variant: this.effort }), ...(this.model !== "default" && rest.length && { model: { providerID, modelID: rest.join("/") } }), parts: [{ id: ascending("prt"), type: "text", text: `${FORK_PREAMBLE}\n\n${spec.prompt}` }] },
      });
      const end = await outcome;
      if (end.status !== "done" && end.status !== "error") await this.server.request(`/session/${forkId}/abort`, { method: "POST", directory: this.cwd }).catch(() => undefined);
      let text = collector.text();
      if (!text && end.status === "done") text = lastAssistantText(await this.server.request<OpenCodeMessage[]>(`/session/${forkId}/message`, { directory: this.cwd }).catch(() => []));
      return result({ ...end, ...clip(text) }, collector);
    } catch (err) {
      return result({ status: "error", error: (err as Error).message, ...(col && clip(col.text())) }, col);
    } finally {
      if (timer) clearTimeout(timer);
      if (onAbort) hooks.signal.removeEventListener("abort", onAbort);
      if (forkId) {
        this.inlines.delete(forkId);
        this.mapper.release(forkId);
        if (!linked) await this.server.request(`/session/${forkId}`, { method: "DELETE", directory: this.cwd }).catch(() => undefined);
      }
      if (callId) this.inlineStops.delete(callId);
      for (const id of this.inlineClaimed) if (!this.mapper.isRunning(id)) this.inlineClaimed.delete(id);
      if (messageID) this.mapper.own.delete(messageID);
    }
  };

  /** Model of the child: the input, else setting `openCodeModel`, else OpenCode's `small_model`, else the parent's (none: OpenCode's default). */
  private async inlineModel(spec: InlineSpec, hooks: InlineHooks) {
    let value = spec.model || hooks.settings?.openCodeModel || undefined;
    value ??= (await this.server.request<{ small_model?: string }>("/config", { directory: this.cwd }).catch(() => undefined))?.small_model || undefined;
    value ??= this.model !== "default" ? this.model : undefined;
    const [providerID, ...rest] = (value ?? "").split("/");
    return value && rest.length ? { providerID: providerID!, modelID: rest.join("/") } : undefined;
  }

  async interrupt() {
    this.autoCmd?.abort(); // an /auto-mode-eval replay: Stop cancels it (the session is idle meanwhile)
    if (this.session.currentState() === "idle") {
      // Only background subagents run (GH-1014): OpenCode aborts them with the idle parent; their cards end as stopped with their events.
      if (this.mapper.backgroundRunning()) await this.abort();
      return;
    }
    this.stopped = true;
    this.setRetry(undefined); // OpenCode waits no more for the retry once the abort reaches it; the line goes at once
    const ways = this.stops.stop();
    // Held blocks first: answering a card would release them (OpenCode already rejected them with that card).
    for (const id of [...this.hold.ids(), ...this.autoRuns.keys()]) this.dropAuto(id);
    // Asks without a card yet: OpenCode still gets their reject.
    for (const id of this.inputAwaited) if (this.reqs.has(id)) this.answerPermission(id, { kind: "interrupt" });
    this.session.interruptPending();
    if (!this.turnPosted) this.endStopped();
    // No caller timeout: a slow answer (a cold or loaded OpenCode) is no failed Stop; the reply does not wait for it. Only a real failure is shown.
    const abort = this.abort();
    if (ways.length) {
      const prev = this.stale;
      const mine: Promise<void> = Promise.all([prev, this.cleanStale(ways, abort)]).then(() => {
        if (this.stale === mine) this.stale = undefined;
      });
      this.stale = mine;
    }
    // The turn's end is read at the abort's answer, or after ABORT_WAIT_MS if it is late (and again at its late answer).
    void Promise.race([abort, sleep(ABORT_WAIT_MS).then(() => true)]).then(async (ok) => {
      if (ok && this.stoppedShows() && (await this.idleInOpenCode())) this.endStopped();
      if (ok) void abort.then(async (late) => late && this.stoppedShows() && (await this.idleInOpenCode()) && this.endStopped());
    });
  }

  /** `POST /abort`, no caller timeout; true when OpenCode answered, false (and a notice) when it failed. */
  private abort(): Promise<boolean> {
    return this.server.request(`/session/${this.id}/abort`, { method: "POST", directory: this.cwd, timeoutMs: 0 }).then(
      () => true,
      (err) => (this.notice(`stop_failed:${ascending("msg")}`, `Could not stop the turn in OpenCode: ${(err as Error).message}`), false),
    );
  }

  /** The turn a Stop hit still runs here. */
  private stoppedShows() {
    return this.session.currentState() !== "idle" && this.turnStop < this.stops.count;
  }

  /**
   * An ask of a stopped turn (OpenCode's loop unwinds after the abort answered) or of a stopped prompt that reached OpenCode late: rejected at once like the asks
   * the Stop found (interrupt()). A card would stay pending after the turn ended, nobody could answer it, and it would hold every restart of OpenCode (openCodeHeld()).
   */
  private afterStop() {
    return this.stoppedShows() || this.hiding();
  }

  /** OpenCode's events of the session are a stopped prompt's (quiet), not a turn shown here. */
  private hiding() {
    return !!this.quiet && !this.stoppedShows();
  }

  private openQuiet() {
    let busy!: () => void;
    let idle!: () => void;
    const started = new Promise<boolean>((r) => (busy = () => r(true)));
    const ended = new Promise<void>((r) => (idle = r));
    const q = { busy, idle, started, ended };
    this.quiet = q;
    return q;
  }

  /** The stopped turn ends here: one interrupted marker, no result, idle. Not a turn begun after the Stop (a prompt sent after it). */
  private endStopped() {
    if (this.session.currentState() === "idle" || this.turnStop >= this.stops.count) return;
    if (!this.aborted) this.session.emit({ type: "turn_interrupted", id: `interrupted:${ascending("msg")}` });
    this.aborted = true;
    this.finish();
  }

  /** OpenCode runs nothing for this session; false when it runs something or its status cannot be read. */
  private async idleInOpenCode() {
    const status = await this.server.request<Record<string, Status>>("/session/status", { directory: this.cwd }).catch(() => undefined);
    return !!status && (status[this.id]?.type ?? "idle") === "idle";
  }

  /**
   * Prompt requests a Stop left on their way: once they settled (and the abort answered, at most ABORT_WAIT_MS), a turn one of them started in
   * OpenCode is aborted. While the stopped turn still shows, that is its end (its events, or the status read); else it is aborted unseen.
   */
  private async cleanStale(ways: Promise<void>[], abort: Promise<boolean>) {
    // Opened at the Stop (interrupt() calls this before any await): from then on, events of a stopped prompt that reaches OpenCode late are
    // hidden once the stopped turn no longer shows here.
    const q = (this.quiet ?? this.openQuiet()) as ReturnType<OpenCodeSession["openQuiet"]>;
    try {
      await Promise.all([Promise.race([abort, sleep(ABORT_WAIT_MS)]), ...ways]);
      if (this.stoppedShows()) {
        // A stopped prompt that reached OpenCode after the first abort runs there: abort again (no event when nothing runs).
        await Promise.race([this.abort(), sleep(ABORT_WAIT_MS)]);
        if (this.stoppedShows() && (await this.idleInOpenCode())) this.endStopped();
        return;
      }
      void this.idleInOpenCode().then((none) => none || q.busy());
      // OpenCode stores the prompt and starts its loop a moment after it answered the request: watched that long.
      if (!(await Promise.race([q.started, sleep(STALE_WATCH_MS).then(() => false)]))) return;
      await Promise.race([this.abort(), sleep(ABORT_WAIT_MS)]);
      await Promise.race([q.ended, sleep(TURN_END_WAIT_MS)]);
    } finally {
      if (this.quiet === q) this.quiet = undefined;
    }
  }

  private async followAgent(agent: unknown) {
    if (typeof agent !== "string") return;
    const list = await this.engine.agents(this.cwd).catch(() => []);
    if (primaryAgents(list).some((a) => a.name === agent) && agent !== this.agentNow()) await this.setAgent(agent).catch(() => {});
  }

  /** One event of the server for this session or one of its subagent sessions. */
  event(payload: Payload) {
    const p = payload.properties;
    const sid = p.sessionID ?? p.part?.sessionID ?? p.info?.sessionID ?? p.info?.id;
    const root = sid === this.id;
    // Before the filters below: a step's files changed on disk whatever the card shows (a stopped prompt that reached OpenCode late, an inline run without a call).
    if (payload.type === "message.part.updated" && p.part?.type === "patch") this.recordPatch(p.part as PatchPart);
    const inline = sid && sid !== this.id ? this.inlines.get(sid) : undefined;
    if (inline) {
      inline.notify(payload);
      // A run without a call to hang under shows nothing yet (its newest events wait for the call); its permission asks still reach the user.
      if (!inline.ui && ["message.updated", "message.part.updated", "message.part.delta", "todo.updated"].includes(payload.type)) {
        if (inline.early) (inline.early.push(payload), inline.early.length > EARLY_EVENTS && inline.early.shift());
        return;
      }
    }
    // A background task's child ended (GH-1014): its card ends, and the session stops showing as working once nothing else runs.
    if (!root && sid && (payload.type === "session.idle" || payload.type === "session.error")) {
      const aborted = payload.type === "session.error" && p.error?.name === "MessageAbortedError";
      const card = this.mapper.childEnded(sid, payload.type === "session.idle" ? "done" : aborted ? "stopped" : "error", Date.now());
      this.emitAll(card);
      // Its pending asks are void: nobody runs the call any more.
      if (this.mapper.backgroundEnded(sid)) for (const [id, r] of [...this.reqs]) if (r.sessionId === sid && this.session.pendingRequest(id)) (this.reqs.delete(id), this.session.cancel(id, ENDED_SUBAGENT));
      if (card.length && this.session.currentState() === "idle") this.session.setState("idle");
      return;
    }
    switch (payload.type) {
      case "message.updated": {
        const info = p.info;
        // plan_exit "Yes" (agent build), or another agent chosen in OpenCode's own UI: follow it. Hidden agents (compaction, title) never match.
        // Only a message created after the last agent choice: a late update of an earlier one (its summary after the turn) is no new choice (GH-905).
        // Both clocks are this machine's (OpenCode runs beside the daemon); a message without a time is followed.
        if (root && info.role === "user" && !this.mapper.own.has(info.id) && info.agent !== this.agentNow() && !this.following && (info.time?.created ?? Infinity) > this.chosenAt) {
          this.following = true;
          void this.followAgent(info.agent).finally(() => (this.following = false));
        }
        if (root && this.hiding()) return;
        if (root) this.noteUsage(info);
        if (root && info.role === "assistant" && !this.quiet && this.session.currentState() !== "idle" && this.ofTurn(info)) this.turnAssistant = { id: info.id, ...(info.providerID && info.modelID && { model: `${info.providerID}/${info.modelID}` }) };
        // A prompt of this turn sent elsewhere (OpenCode's own UI, a compaction); ours are noted when sent (a late update of a stopped one is not this turn's).
        if (root && info.role === "user" && !this.mapper.own.has(info.id) && this.session.currentState() !== "idle") this.turnUsers.add(info.id);
        // OpenCode aborted the turn on its own (no session.error, not our Stop): say so instead of ending silently.
        if (root && info.role === "assistant" && info.error?.name === "MessageAbortedError" && info.time?.completed && !this.aborted && !this.stopped && this.session.currentState() !== "idle" && this.selfAbort !== info.id && this.ofTurn(info)) {
          this.selfAbort = info.id;
          this.failed = true;
          this.notice(`aborted:${info.id}`, SELF_ABORT);
        }
        return this.emitAll(this.mapper.message(info));
      }
      case "message.part.updated":
        return root && this.hiding() ? undefined : this.emitAll(this.mapper.part(p.part));
      case "message.part.delta":
        return p.field === "text" && !(root && this.hiding()) ? this.emitAll(this.mapper.delta(p.partID, p.delta)) : undefined;
      case "todo.updated":
        return this.session.emit(this.mapper.todos(p.sessionID, p.todos as OpenCodeTodo[]));
      case "permission.asked":
        return this.askPermission(p as PermissionAsked);
      case "question.asked":
        return this.askQuestion(p as QuestionAsked);
      case "permission.replied":
      case "question.replied":
      case "question.rejected":
        // Settled in OpenCode's own UI, or by the "always" cascade of another answer: our reply was settled before this event.
        return this.session.pendingRequest(p.requestID) ? this.session.cancel(p.requestID, ANSWERED) : void this.dropAuto(p.requestID);
      case "session.status": {
        if (!root) return;
        const s = p.status as Status;
        if (s.type === "busy" && this.hiding()) return this.quiet!.busy();
        if (this.hiding()) return;
        this.statusEvents++;
        // The reason of the wait shows until the next attempt (busy) or the end (idle) replaces it.
        this.setRetry(s.type === "retry" ? retryOf(s) : undefined);
        if (s.type === "busy" && this.session.currentState() === "idle") (this.beginTurn(), this.session.setState("running"));
        return;
      }
      case "session.idle":
        if (root && this.hiding()) return this.quiet!.idle();
        return root ? this.finish() : undefined;
      case "session.error": {
        if (!root) return;
        if (p.error?.name === "MessageAbortedError") {
          // One marker per turn (interrupt() may have ended it already); none for a stopped prompt that reached OpenCode late.
          if (this.hiding() || this.session.currentState() === "idle" || this.aborted) return;
          this.aborted = true;
          return this.session.emit({ type: "turn_interrupted", id: `interrupted:${ascending("msg")}` });
        }
        this.failed = true;
        this.limit = limitOfApiError(p.error, Date.now());
        // One warning per turn, in its own place: the id is the turn's assistant message (the history shows the same one after a restore), else the turn's.
        const key = errorKey(p.error);
        if (this.errorKeys.has(key)) return;
        this.errorKeys.add(key);
        const model = this.model !== "default" ? this.model : this.turnAssistant?.model;
        return this.session.emit({ type: "notice", id: `error:${this.turnAssistant?.id ?? this.turnKey}`, level: "warning", text: errorText(p.error, { ...(model && { model }), ...(this.lastAttempt > 0 && { attempts: this.lastAttempt }) }) });
      }
      case "session.updated": {
        if (!root) return;
        const revert: string | undefined = p.info?.revert?.messageID;
        // Reverted elsewhere (OpenCode's /undo): cut like our own rewind. Unreverted elsewhere (/redo): read the restored messages again.
        if (revert && revert !== this.revertAt) (this.revertAt = revert, this.session.emit({ type: "rewind", id: randomUUID(), userMessageId: revert }));
        else if (!revert && this.revertAt) void (this.resyncing?.then(() => this.resync()) ?? this.resync()); // a read already in flight may predate the unrevert
        return typeof p.info?.title === "string" ? this.engine.onTitle?.(this.id, p.info.title) : undefined;
      }
    }
  }
  /** The `patch` parts already read (part events repeat). */
  private readonly patched = new Set<string>();
  /** A step of the agent changed files: the content they had before goes to Local history (opencode-snapshot.ts). Async, never blocks the event pump. */
  private recordPatch(part: PatchPart) {
    const onEdit = this.opts.onFileEdit;
    if (!onEdit || !part.id || this.patched.has(part.id)) return;
    if (this.patched.size >= 5000) this.patched.clear();
    this.patched.add(part.id);
    void contentBefore(this.engine.snapshots, this.cwd, this.id, part).then((list) => list.forEach(([path, before]) => onEdit(path, before)), () => {});
  }
  private emitAll(parts: ReturnType<OpenCodeMapper["part"]>) {
    for (const part of parts) this.session.emit(part);
    if (parts.some((p) => p.type === "tool_call" && p.tool === INLINE_TOOL)) this.lateClaims();
  }
  /** A new `inline_task` call: a run that found none yet takes it. */
  private lateClaims() {
    for (const run of this.inlines.values()) {
      if (run.ui || !run.attach) continue;
      const id = run.taskId ? this.mapper.inlineTaskCall(run.taskId) : this.mapper.runningCall(INLINE_TOOL, run.input, this.inlineClaimed, this.inlineWaiting.size === 1);
      if (id) run.attach(id);
    }
  }
  /** An event of an inline run that waited for its call, shown now (the run's collector read it already). */
  private replay(e: Payload) {
    const p = e.properties;
    if (e.type === "message.updated") this.emitAll(this.mapper.message(p.info));
    else if (e.type === "message.part.updated") this.emitAll(this.mapper.part(p.part));
    else if (e.type === "message.part.delta" && p.field === "text") this.emitAll(this.mapper.delta(p.partID, p.delta));
    else if (e.type === "todo.updated") this.session.emit(this.mapper.todos(p.sessionID, p.todos as OpenCodeTodo[]));
  }

  /**
   * OpenCode 1 can ask before its event with the call's input (an MCP tool asks as it starts). A daemon tool's card is made from the input, so it waits for it:
   * without one the user would approve an empty card. `true`: the wait is under way, or the ask is gone.
   */
  private awaitsInput(e: PermissionAsked): boolean {
    const callId = e.tool?.callID;
    if (!callId || !isDaemonCardTool(mapTool(e.permission, e.metadata).tool)) return false;
    const has = () => {
      const c = this.mapper.call(callId);
      return c?.type === "tool_call" && !!Object.keys(c.input as object).length;
    };
    if (has() || this.inputAwaited.has(e.id)) return false;
    this.inputAwaited.add(e.id);
    // Marks the ask as taken: a resync lists it again.
    this.reqs.set(e.id, { kind: "permission", permission: e.permission, callId, sessionId: e.sessionID });
    void (async () => {
      for (let i = 0; i < INPUT_WAIT_STEPS && !has() && this.reqs.has(e.id); i++) await new Promise((r) => setTimeout(r, 50));
      // Gone: answered or stopped meanwhile (dropAuto, interrupt).
      if (this.reqs.has(e.id)) {
        // Never an empty card for a tool that always asks: the user would approve content they cannot see.
        if (!has() && noAlways(this.opts, mapTool(e.permission, e.metadata).tool)) this.answerPermission(e.id, { kind: "expire", message: NO_INPUT });
        else (this.reqs.delete(e.id), this.askPermission(e));
      }
      this.inputAwaited.delete(e.id);
    })();
    return true;
  }

  private askPermission(e: PermissionAsked) {
    // `reqs` without a pending request: the worker_start card is being made.
    if (this.session.pendingRequest(e.id) || this.reqs.has(e.id)) return;
    // A stopped background subagent's ask stays listed in OpenCode: nobody waits for it (GH-1014).
    if (this.mapper.backgroundEnded(e.sessionID)) return;
    if (this.afterStop()) return (this.reqs.set(e.id, { kind: "permission", permission: e.permission, callId: e.tool?.callID }), this.answerPermission(e.id, { kind: "interrupt" }));
    // Don't ask: the block has no ask rule, so a request is one the rules missed (a tool OpenCode asks for by default, a subagent's session): refused at once, no card.
    if (this.permissionMode === "dontAsk") {
      const card = e.tool?.callID && this.mapper.deny(e.tool.callID);
      if (card) this.session.emit(card);
      if (e.tool?.callID) this.denyInline(e.tool.callID);
      return this.post(`/permission/${e.id}/reply`, { reply: "reject", message: DONT_ASK });
    }
    if (this.awaitsInput(e)) return;
    const call = e.tool?.callID ? this.mapper.call(e.tool.callID) : undefined;
    const mapped = call?.type === "tool_call" ? call : undefined;
    // The ask can come before the call has its input (the call is still pending): the permission's own metadata then names it (bash: the command).
    const fallback = mapTool(e.permission, e.metadata);
    const tool = mapped?.tool ?? fallback.tool;
    // In config, "all edits" is a saved edit rule: acceptEdits would add asks the OpenCode config does not have (GH-705).
    const edit = e.permission === "edit" && !!e.always?.includes("*") && this.permissionMode !== "config" && this.permissionMode !== "auto";
    // worker_start and the tools that always ask: no "always" rule, the card is the user's only gate (as for Claude).
    const start = noAlways(this.opts, tool);
    const suggestions: PermissionUpdate[] = edit
      ? [{ type: "setMode", mode: "acceptEdits", destination: "session" }]
      : e.always?.length && !start
        ? [{ type: "addRules", rules: e.always.map((ruleContent) => ({ toolName: tool, ruleContent })), behavior: "allow", destination: "session" }]
        : [];
    this.reqs.set(e.id, { kind: "permission", permission: e.permission, always: edit || start ? undefined : e.always, callId: e.tool?.callID, sessionId: e.sessionID });
    // A background subagent asks while the main agent is idle: the card names it.
    const background = this.mapper.backgroundOf(e.sessionID);
    // The same for a background inline run (GH-1075).
    const bgRun = [...this.bgInline.values()].find((b) => b.childId === e.sessionID);
    const input: Record<string, unknown> = mapped && Object.keys(mapped.input as object).length ? (mapped.input as Record<string, unknown>) : { ...(!mapped && { patterns: e.patterns ?? [] }), ...fallback.input };
    const part = {
      type: "permission_request" as const,
      id: e.id,
      requestId: e.id,
      toolUseId: e.tool?.callID ?? e.id,
      tool,
      input,
      ...(background ? { title: `Background subagent "${background.description}" asks to use ${tool}` } : bgRun ? { title: `Background inline task "${bgRun.title}" asks to use ${tool}` } : !mapped && { title: `OpenCode asks to use ${e.permission}: ${(e.patterns ?? []).join(", ")}` }),
      noEdit: true as const,
      suggestions,
      settled: false,
      at: Date.now(),
    };
    // Auto mode (GH-1195): a classifier model decides; worker_start and the claude-ui tools that ask keep their cards (the user's gate, their side effects).
    if (this.permissionMode === "auto" && !isDaemonCardTool(tool) && !this.auto.stopped() && this.auto.decides(e.permission)) return void this.autoDecide(e, part, { tool, input, callId: e.tool?.callID });
    this.showCard(e.id, part, tool, input);
  }

  /** The card of a permission request: the claude-ui tools that ask (terminal_run) and worker_start get their own ("always" suggestions stay for the claude-ui ones). */
  private showCard(id: string, part: Part & { type: "permission_request" }, tool: string, input: Record<string, unknown>, title?: string) {
    // The user's answer on a card auto mode handed over is a label of its decision (GH-1205); an answer of Stop, or of OpenCode itself, is none.
    const reply = (r: Reply) => (this.auto.label(id, labelOf(r)), this.answerPermission(id, r));
    // shortcut: noEdit, so the worker card's input (the inherited mode pinned) is not sent; the handler reads the coordinator's mode when it runs.
    const daemonCard = showDaemonCard({
      opts: this.opts,
      id: this.id,
      tool,
      input,
      pending: () => this.reqs.has(id),
      show: (cardTitle, onAllow, details) => this.session.request({ part: { ...part, ...(cardTitle !== undefined && { title: cardTitle }), ...(details && { details }) }, onAllow, reply }),
      allowOnce: () => this.answerPermission(id, { kind: "allow", decision: "allow" }),
    });
    if (!daemonCard) this.session.request({ part: { ...part, ...(title !== undefined && { title }) }, reply });
  }

  /** Asks the classifier; its verdict answers OpenCode, or the card shows (unsure, failed, a block that would cancel another ask). */
  private async autoDecide(e: PermissionAsked, part: Part & { type: "permission_request" }, c: { tool: string; input: Record<string, unknown>; callId?: string }) {
    const run = new AbortController();
    this.autoRuns.set(e.id, run);
    const verdict = await this.auto.decide({ requestId: e.id, ocSession: e.sessionID, permission: e.permission, patterns: e.patterns ?? [], tool: c.tool, input: c.input }, run.signal);
    if (this.autoRuns.get(e.id) !== run) return; // settled elsewhere (OpenCode's own app, Stop, a resync)
    this.autoRuns.delete(e.id);
    // The user left Auto mode while the classifier ran: the verdict is no longer theirs to act on, the card decides.
    if (this.permissionMode !== "auto") return this.showCard(e.id, part, c.tool, c.input);
    if (verdict.kind === "allow") return this.answerPermission(e.id, { kind: "allow", decision: "allow" }); // no note: an allowed call looks like any other
    if (verdict.kind === "block") {
      // OpenCode rejects every pending ask of the session with one reject: the block waits until its siblings are answered (GH-1213).
      this.hold.hold(e.id, e.sessionID, (first) => this.carryBlock(e, part, c, verdict, first));
      return void this.releaseHeld(e.sessionID);
    }
    this.showCard(e.id, part, c.tool, c.input, part.title?.startsWith("Background") ? `${part.title}. ${verdict.title}` : verdict.title);
  }

  /** Carries out the held blocks of `ocSession` when no other ask of it is pending. */
  private releaseHeld(ocSession: string) {
    return this.hold.release(ocSession, () => [...this.reqs].some(([id, r]) => r.kind === "permission" && r.sessionId === ocSession && !this.hold.has(id)));
  }

  /** A held block's turn: the denial note, the count, the reject. A later block of one release has no reply of its own to wait for: OpenCode's cascade settled it. */
  private async carryBlock(e: PermissionAsked, part: Part & { type: "permission_request" }, c: { tool: string; input: Record<string, unknown>; callId?: string }, verdict: Extract<AutoVerdict, { kind: "block" }>, first: boolean) {
    if (!this.reqs.has(e.id)) return; // settled elsewhere meanwhile
    // The user left Auto mode during the hold: the verdict is no longer theirs to act on, the card decides.
    if (this.permissionMode !== "auto") return this.showCard(e.id, part, c.tool, c.input);
    const card = c.callId && this.mapper.annotate(c.callId, { denial: { by: "classifier", reason: blockReason(verdict.category) } });
    if (card) this.session.emit(card);
    this.auto.blocked();
    await this.answerPermission(e.id, { kind: "deny", message: blockMessage(verdict.category, verdict.reason) }, !first);
  }

  private askQuestion(e: QuestionAsked) {
    if (this.session.pendingRequest(e.id) || this.session.detachedQuestion(e.id)) return;
    const questions: Question[] = e.questions.map((q) => ({ question: q.question, header: q.header, options: q.options.map((o) => ({ label: o.label, description: o.description })), multiSelect: q.multiple ?? false }));
    this.reqs.set(e.id, { kind: "question", questions });
    if (this.afterStop()) return this.answerQuestion(e.id, { kind: "interrupt" });
    this.session.request({ part: { type: "question", id: e.id, requestId: e.id, toolUseId: e.tool?.callID ?? e.id, questions, settled: false, at: Date.now() }, reply: (r) => this.answerQuestion(e.id, r) });
  }

  /** Call `callId` was denied: the inline run it belongs to lists it (the others do not know the call). */
  private denyInline(callId: string) {
    for (const run of this.inlines.values()) run.deny?.(callId);
  }

  /** `quiet`: a failure is not shown (a reply OpenCode's cascade already settled answers 404). The promise never rejects. */
  private post(path: string, body: unknown, quiet = false): Promise<void> {
    return this.server.request(path, { method: "POST", directory: this.cwd, body }).then(
      () => undefined,
      (err) => (quiet ? undefined : this.occurrence("answer_failed", `Could not answer OpenCode: ${(err as Error).message}`)),
    );
  }

  /** A reply a held block's reject must not overtake (it would cancel the call this reply answers). */
  private tracked(sessionId: string | undefined, sent: Promise<void>) {
    if (sessionId) this.hold.track(sessionId, sent);
    return sent;
  }

  /** A reject of a sibling: OpenCode rejects every pending ask of the session with it, the held blocks too; their own rejects then answer 404 and say nothing. */
  private rejected(sessionId: string | undefined, sent: Promise<void>) {
    if (sessionId) this.hold.rejectedBy(sessionId);
    return this.tracked(sessionId, sent);
  }

  /** Answers the ask, then lets the held blocks of its session go when it was the last other ask. */
  private answerPermission(id: string, r: Reply, quiet = false) {
    const sessionId = this.reqs.get(id)?.sessionId;
    const done = this.replyPermission(id, r, quiet);
    if (sessionId) void this.releaseHeld(sessionId);
    return done;
  }

  private replyPermission(id: string, r: Reply, quiet: boolean) {
    const req = this.reqs.get(id);
    this.reqs.delete(id);
    if (!req) return;
    const path = `/permission/${id}/reply`;
    const denied = () => {
      if (req.callId) this.denyInline(req.callId);
      return req.callId && this.mapper.deny(req.callId);
    };
    switch (r.kind) {
      case "allow":
        if (r.decision === "allow") {
          // Not awaited, but a held block's reject waits for it (a reject overtaking it would cancel this call too).
          return this.tracked(req.sessionId, this.post(path, { reply: "once" }));
        }
        if (req.always) {
          this.tracked(req.sessionId, this.post(path, { reply: "always" }));
          return this.persist(req.permission!, req.always);
        }
        // Edit outside config: "always" would only live in the server's memory; "all edits" is the acceptEdits mode, saved with the session.
        this.tracked(req.sessionId, this.post(path, { reply: "once" }));
        return void this.setPermissionMode("acceptEdits").catch((err) => this.occurrence("mode_failed", `Could not switch the mode: ${(err as Error).message}`));
      case "deny":
      case "expire":
      case "interrupt": {
        const card = denied();
        if (card) this.session.emit(card);
        // With a message OpenCode's turn goes on; without one it ends.
        return this.rejected(req.sessionId, this.post(path, { reply: "reject", ...((r.kind === "deny" || r.kind === "expire") && r.message && { message: r.message }) }, quiet));
      }
      case "cancel":
        if (r.message !== ANSWERED) void this.rejected(req.sessionId, this.post(path, { reply: "reject" }));
    }
  }

  private answerQuestion(id: string, r: Reply) {
    const req = this.reqs.get(id);
    this.reqs.delete(id);
    if (!req) return;
    if (r.kind === "answer") {
      const answers = req.questions!.map((q) => (r.answers[q.question] === undefined ? [] : (r.choices?.[q.question] ?? (q.multiSelect ? splitLabels(r.answers[q.question]!, q.options.map((o) => o.label)) : [r.answers[q.question]!]))));
      return this.post(`/question/${id}/reply`, { answers });
    }
    // A coordinator question: OpenCode gets the detached text as the answer (a reject would stop its loop); the user answers the card later.
    if (r.kind === "detach" || r.kind === "expire") return this.post(`/question/${id}/reply`, { answers: req.questions!.map(() => [r.message]) });
    if (r.kind !== "cancel" || r.message !== ANSWERED) this.post(`/question/${id}/reject`, {});
  }

  private saving: Promise<void> = Promise.resolve();
  /** "Always allow" of a permission other than edit: the patterns join the session ruleset (and survive restarts). */
  private persist(permission: string, patterns: string[]) {
    const rules = patterns.map((pattern): Rule => ({ permission, pattern, action: "allow" })).filter((r, i, all) => all.findIndex((o) => o.pattern === r.pattern) === i && !this.always.some((a) => a.permission === r.permission && a.pattern === r.pattern && a.action === r.action));
    if (!rules.length) return;
    this.always.push(...rules);
    const always = [...this.always];
    // OpenCode appends: only the new rules go in a fresh always section (the earlier ones stay in the session), then the denials again over every always rule: the new rule must not beat them (GH-705). Saves are sent one after another.
    const write = async () => {
      const permission = [marker("always"), ...rules, ...denialTail(always, denialsOf(await this.agentPermission(await this.agentName())), this.readOnly())];
      await this.server.request(`/session/${this.id}`, { method: "PATCH", directory: this.cwd, body: { permission } });
    };
    this.saving = this.saving.then(write).catch((err) => {
      // Not saved: forget the rules, so the next Always allow of the same call saves it again.
      this.always = this.always.filter((a) => !rules.includes(a));
      this.occurrence("persist_failed", `Could not save the rule: ${(err as Error).message}`);
    });
  }

  /**
   * Bash mode (`!`): OpenCode runs `command` in the folder without a model call (`POST /shell`; the request answers when it ends). Its events
   * come as the Bash card (the mapper's `bash` tool), the turn is the command run, no `turn_result`. Stop = abort.
   */
  bash(command: string) {
    if (!this.session.isLive()) throw new Error(`session ${this.id} is not live (${this.session.currentState()})`);
    if (this.session.currentState() !== "idle" || this.session.pendingCount()) throw new Error("session is busy: wait for the turn to end");
    if (this.shellRun) throw new Error("a shell command is already running");
    const messageID = ascending("msg");
    this.mapper.own.add(messageID);
    this.shellRun = true;
    this.stopped = false;
    this.sentAt = Infinity;
    this.beginTurn();
    this.turnUsers.add(messageID);
    this.session.setState("running");
    const model = this.model.split("/");
    const done = () => (this.sentAt = Date.now());
    void this.afterStale().then((go) => {
      if (!go) return void done();
      this.server
        .request(`/session/${this.id}/shell`, { method: "POST", directory: this.cwd, timeoutMs: 0, body: { messageID, command, agent: this.agentNow(), ...(this.model !== "default" && model.length > 1 && { model: { providerID: model[0], modelID: model.slice(1).join("/") } }) } })
        .then(done, (err) => {
          done();
          this.occurrence("shell_failed", `Could not run the command in OpenCode: ${(err as Error).message}`);
          this.shellRun = false;
          this.toIdle();
        });
    });
  }
  subscribed() {}
  beforeStateEvent() {}
  /**
   * The session went idle (a request was answered, a turn ended): end notices that waited for it go now. Deferred: Session calls this inside
   * setState("idle"), i.e. inside toIdle(), and a notice turn begun there would reset the ending turn's limit, abort and turnEnd before finish() reads them.
   */
  idle() {
    queueMicrotask(() => this.flushNotices());
  }
  bashCwdPinned = () => false;
  /** Stop agent: aborts the child session of the task call. */
  stopSubagent = async (callId: string) => {
    const inline = this.inlineStops.get(callId);
    for (const b of this.bgInline.values()) if (b.callId === callId) b.stopRequested = true;
    if (inline) return inline(), true; // the run aborts its child and ends as stopped
    const child = this.mapper.childOf(callId);
    if (!child) return false;
    await this.server.request(`/session/${child}/abort`, { method: "POST", directory: this.cwd });
    return true;
  };
  /** Run in background (GH-1242): the relay of the model's Bash call is signalled; its OpenCode call then ends with the placeholder and the card shows the running shell. */
  backgroundShell = async (id: string) => {
    const shells = this.engine.shells;
    if (!shells || !this.mapper.isForegroundShell(id) || !shells.move(id)) return false;
    this.emitAll(this.mapper.shellMoved(id));
    return true;
  };
  stopShell = async (id: string) => this.mapper.isMovedShell(id) && !!this.engine.shells?.kill(id);
  shellOutput = async (id: string) => (this.mapper.isMovedShell(id) || this.mapper.shellEnd(id) ? this.engine.shells?.output(id) : undefined);
  ownsShell = (callId: string) => this.mapper.ownsCall(callId);
  /** The relay of a call registered, or a moved shell ended: the card follows; an end also sends the notice that tells the model (as a background inline run's). */
  shellEvent(callId: string, e: ShellEvent) {
    if (e.kind === "ready") return this.emitAll(this.mapper.shellReady(callId));
    const info = this.engine.shells?.info(callId);
    const wasMoved = this.mapper.isMovedShell(callId);
    this.emitAll(this.mapper.shellEnded(callId, e.stopped ? { stopped: true } : { exit: e.exit ?? 0 }));
    if (!wasMoved || !info || !this.session.isLive()) return;
    const tail = this.engine.shells?.output(callId)?.output ?? "";
    // A kill is the user's own act: its notice waits for the next prompt, as a stopped inline run's.
    this.notices.push({ turn: !e.stopped, content: shellNoticeText({ callId, command: info.command, out: info.out, ...(e.stopped ? { stopped: true } : { exit: e.exit }), tail }) });
    this.flushNotices();
    if (this.session.currentState() === "idle") this.session.setState("idle");
  }

  /** The stored messages and what a revert to before the user message `id` covers: the files its turn and every later turn changed. */
  private async rewindPlan(id: string) {
    const stored = await this.server.request<OpenCodeMessage[]>(`/session/${this.id}/message`, { directory: this.cwd });
    // Messages cut by an earlier revert are hidden: their changes are already undone and count once.
    const cut = this.revertAt ? stored.findIndex((m) => m.info.id === this.revertAt) : -1;
    const all = cut < 0 ? stored : stored.slice(0, cut);
    const at = all.findIndex((m) => m.info.id === id && m.info.role === "user");
    if (at < 0) throw new Error("unknown message");
    const diffs = all.slice(at).flatMap((m) => (m.info.role === "user" && typeof m.info.summary === "object" ? (m.info.summary.diffs ?? []) : []));
    const filesChanged = [...new Set(diffs.map((d) => d.file))];
    // The revert restores files and conversation together (no variant of either), so only `both`, or `conversation` when no file changed.
    const preview: RewindPreview = { filesChanged, insertions: diffs.reduce((n, d) => n + d.additions, 0), deletions: diffs.reduce((n, d) => n + d.deletions, 0), conversation: true, modes: filesChanged.length ? ["both"] : ["conversation"] };
    return { all, at, preview };
  }
  previewRewind = async (id: string) => (await this.rewindPlan(id)).preview;
  /** OpenCode revert to before the user message `id`; the messages stay stored, the mark hides them until the next prompt removes them. */
  rewind = async (id: string, mode: RewindMode) => {
    if (this.session.currentState() !== "idle") throw new Error("Stop the turn first");
    // A background inline run writes files and reports into this conversation: a rewind under it would restore files it then changes (as the Claude engine).
    if (this.bgInline.size) throw new Error("A background inline task is running: stop it first (Stop on its card), then rewind.");
    const { all, at, preview } = await this.rewindPlan(id);
    if (!preview.modes!.includes(mode)) throw new Error(`OpenCode rewinds ${preview.modes![0] === "both" ? "code and conversation together" : "the conversation only"}`);
    const before = this.revertAt;
    this.revertAt = id; // the session.updated of this revert is not an external one
    await this.server.request(`/session/${this.id}/revert`, { method: "POST", directory: this.cwd, body: { messageID: id } }).catch((err) => ((this.revertAt = before), Promise.reject(err)));
    this.session.emit({ type: "rewind", id: randomUUID(), userMessageId: id });
    this.usage = undefined;
    for (const m of all.slice(0, at)) this.noteUsage(m.info);
    void this.emitUsage();
  };
  sync = async () => {};
  close = async () => {
    this.stopBackground();
    // The shells this session moved to the background end with it (they are its commands).
    for (const id of this.mapper.movedShells()) this.engine.shells?.kill(id);
    for (const id of [...this.hold.ids(), ...this.autoRuns.keys()]) this.dropAuto(id);
    this.engine.remove(this);
    this.engine.mcp?.drop(this.id);
    // The disconnect reads the folder's MCP state too: never cut off, and close does not wait for it.
    if (this.server.running()) for (const key of this.mcpOn) void this.server.request(`/mcp/${mcpName(this.id, key)}/disconnect`, { method: "POST", directory: this.cwd, timeoutMs: 0 }).catch(() => {});
  };
  activity = () => ({ received: 0, at: 0, progress: 0 });
  live = () => this.server.running();
  reloadPlugins = async () => undefined;
  restartQuery() {}
  releaseQuery = () => false;
  externalTurnRunning = () => false;
  untitled = () => false;
  bashRunning = () => this.shellRun;
  /** A background subagent (task with `background`) still runs: the session shows as working while it is idle. */
  working = () => this.mapper.backgroundRunning() || this.bgInline.size > 0;
  takesQueued = () => this.session.currentState() === "idle" && this.session.pendingCount() === 0 && !this.compactingInPlace;

  /** A quick compact in place runs (`compactInPlace`): prompts wait in the queue. */
  private compactingInPlace = false;
  quickCompacting = () => this.compactingInPlace;
  /** A background subagent does not block it: the server runs on and the subagent reports to the same session (`quickCompactKeepsTasks`). */
  compactBlock = () => (this.compactingInPlace ? "Quick compact running" : this.idleBlock());
  private idleBlock = () => (this.session.currentState() !== "idle" || this.session.pendingCount() || this.shellRun ? "Turn running" : undefined);
  /**
   * Quick compact in place (docs/spec.md "Quick compact"): the queue is locked while `prepare` builds the digest; `append` writes it into OpenCode's database
   * (quick-compact-opencode-db.ts; the server keeps running and sends no event for it), then the `compaction` part is emitted here. The digest's files get an
   * always-allow rule, as a new-session quick compact's do.
   */
  async compactInPlace(prepare: () => Promise<CompactPlan | undefined>): Promise<boolean> {
    const busy = (reason: string) => Object.assign(new Error(reason), { code: "quick_compact_busy" });
    const block = this.compactBlock();
    if (block) throw busy(block);
    this.setCompacting(true);
    try {
      const plan = await prepare();
      if (!plan) return false;
      const late = this.idleBlock();
      if (late) throw busy(late);
      const rows = await plan.append();
      this.revertAt = undefined;
      this.session.emit({ type: "compaction", id: rows.summary, trigger: "manual", summary: plan.digest });
      if (this.usage && plan.tokens !== undefined) {
        const input = Math.round(plan.tokens);
        this.usage = { ...this.usage, tokens: { input, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } };
        void this.emitUsage();
      }
      const digestFiles = join(configDir(), "quick-compact", "*");
      if (!this.always.some((r) => r.permission === "external_directory" && r.pattern === digestFiles)) this.persist("external_directory", [digestFiles]);
      return true;
    } finally {
      this.setCompacting(false);
      // Queued prompts and worker notices start now: the state event kicks the queue.
      this.session.setState(this.session.currentState());
    }
  }
  private setCompacting(on: boolean) {
    this.compactingInPlace = on;
    this.session.emit({ type: "quick_compact", id: "quick_compact", running: on });
  }
}

class OpenCodeEngineImpl implements Engine {
  readonly name = "opencode" as const;
  readonly support = OPENCODE_SUPPORT;
  readonly capabilities = OPENCODE_CAPABILITIES;
  private readonly sessions = new Set<OpenCodeSession>();
  private unsubscribe: (() => void) | undefined;
  private unwatch: (() => void) | undefined;
  private readonly providerLists = new Map<string, Promise<ProviderList>>();
  /** Names of the daemon's own MCP servers attached to OpenCode (`mcpName()`): the MCP servers dialog leaves them out. */
  readonly attached = new Set<string>();
  /** Set by the catalogue: makes the session a /clear hands over to. */
  createHeir?: CreateHeir;

  constructor(
    readonly server: OpenCodeServer,
    readonly onTitle?: (id: string, title: string) => void,
    readonly mcp?: OpenCodeMcpRoute,
    readonly visualizeOn?: () => boolean,
    /** A Fork run made its fork session: the link is saved (hidden from the list, deleted with the parent, restored under the call). */
    readonly onFork?: (forkId: string, link: { sessionId: string; callId: string; prefix: number }) => void,
    readonly forksOf?: (id: string) => ForkLink[],
    /** An inline task matched its call: its link is saved (sessions.json `inlineOf`). */
    readonly onInline?: (inlineId: string, link: { sessionId: string; callId: string; denied?: string[] }) => void,
    readonly inlinesOf?: (id: string) => InlineLink[],
    /** The tool-less one-shot prompt (opencode-oneshot.ts) Auto mode's classifier runs on; none: Auto mode never decides. */
    readonly oneShot?: (r: OneShotRequest) => Promise<string>,
    /** Setting `opencode.autoModel`: the classifier's `provider/model`, "" = the session's own. */
    readonly autoModel?: () => string,
    /** Settings `opencode.auto*` (GH-1234): the Auto mode policy and scope options, read at each ask. */
    readonly autoOptions?: () => AutoOptions,
    /** The decision log of auto mode (GH-1205) and the settings that govern it. */
    readonly autoLog?: DecisionLog,
    readonly autoLogSettings?: () => { autoModeLog?: boolean },
    /** Run in background for the model's Bash calls (GH-1242, opencode-shells.ts); none: the calls have no button. */
    readonly shells?: OpenCodeShells,
  ) {}

  /** OpenCode's snapshot store: the data folder, and `projectID` and `worktree` per folder (cached; a failed read is not). */
  readonly snapshots: SnapshotSource = (() => {
    const projects = new Map<string, Promise<{ projectID: string; worktree: string }>>();
    return {
      data: () => this.server.dataDir(),
      project: (cwd, sessionId) => {
        const key = `${sessionId}\0${cwd}`;
        let hit = projects.get(key);
        if (!hit) {
          hit = (async () => {
            const [row, path] = await Promise.all([this.server.request<{ projectID: string }>(`/session/${sessionId}`, { directory: cwd }), this.server.request<{ worktree: string }>("/path", { directory: cwd })]);
            if (!row?.projectID || !path?.worktree) throw new Error("no project id or worktree");
            return { projectID: row.projectID, worktree: path.worktree };
          })();
          projects.set(key, hit);
          hit.catch(() => projects.delete(key));
        }
        return hit.then((v) => v, () => undefined);
      },
    };
  })();

  permissionModes = (o: { allowBypass?: boolean; supportsAuto?: boolean }) => permissionModesFor({ ...o, supportsAuto: true, modes: OPENCODE_PERMISSION_MODES });

  open(session: Session, opts: SessionOpts, restored?: Restored) {
    return new OpenCodeSession(this, session, opts, restored?.history as OpenCodeHistory | undefined);
  }

  add(s: OpenCodeSession) {
    this.sessions.add(s);
    this.unwatch ??= this.shells?.watch((callId, e) => {
      // A moved shell's end belongs to the session of its call; a relay that registered may come before the call's part reached any session: every mapper notes it.
      for (const o of this.sessions) if (e.kind === "ready" || o.ownsShell(callId)) o.shellEvent(callId, e);
    });
    this.unsubscribe ??= this.server.events({
      event: (_dir, payload) => {
        const p = payload.properties;
        const sid: string | undefined = p.sessionID ?? p.part?.sessionID ?? p.info?.sessionID ?? p.info?.id;
        if (sid) for (const o of this.sessions) if (o.owns(sid)) o.event(payload);
      },
      resync: () => (this.commandLists.clear(), this.agentLists.clear(), this.defaults.clear(), this.sessions.forEach((o) => void o.resync())),
    });
  }
  remove(s: OpenCodeSession) {
    this.sessions.delete(s);
    if (!this.sessions.size) (this.unsubscribe?.(), (this.unsubscribe = undefined), this.unwatch?.(), (this.unwatch = undefined));
  }

  private agentLists = new Map<string, { at: number; list: Promise<OpenCodeAgent[]> }>();
  private defaults = new Map<string, { at: number; name: Promise<string> }>();
  /** The last known default agent per folder: the synchronous reads (session info) use it until the first `defaultAgent` answers. */
  private defaultKnown = new Map<string, string>();
  defaultAgentKnown = (cwd: string) => this.defaultKnown.get(cwd) ?? "build";
  /**
   * The agent OpenCode runs a prompt as when none is chosen: the config's `default_agent` when it is a visible primary agent, else `build`, else the
   * first primary agent, else `build`. Cached with the agent list (60 s); a failed `GET /config` or `GET /agent` falls back without a notice.
   */
  defaultAgent(cwd: string): Promise<string> {
    const hit = this.defaults.get(cwd);
    if (hit && Date.now() - hit.at < 60_000) return hit.name;
    const name = (async () => {
      let failed = false;
      const primary = primaryAgents(await this.agents(cwd).catch(() => ((failed = true), [])));
      const configured = (await this.server.request<{ default_agent?: string }>("/config", { directory: cwd }).catch(() => undefined))?.default_agent;
      const pick = primary.find((a) => a.name === configured)?.name ?? primary.find((a) => a.name === "build")?.name ?? primary[0]?.name ?? "build";
      if (failed) this.defaults.delete(cwd);
      else this.defaultKnown.set(cwd, pick);
      return pick;
    })();
    this.defaults.set(cwd, { at: Date.now(), name });
    return name;
  }
  /** The primary agents of a folder, the default agent first (the chooser preselects the first). */
  async primaryFirst(cwd: string): Promise<OpenCodeAgent[]> {
    const [list, first] = [primaryAgents(await this.agents(cwd)), await this.defaultAgent(cwd)];
    return [...list.filter((a) => a.name === first), ...list.filter((a) => a.name !== first)];
  }
  /** The primary agents (default first) and the subagents of a folder, from the one cached `GET /agent`. */
  async agentSets(cwd: string): Promise<{ primary: OpenCodeAgent[]; subagents: OpenCodeAgent[] }> {
    const primary = await this.primaryFirst(cwd);
    return { primary, subagents: subagents(await this.agents(cwd)) };
  }
  /** `GET /agent` of a folder (project agents differ per folder), cached 60 s; dropped when the server restarts. */
  agents(cwd: string): Promise<OpenCodeAgent[]> {
    const hit = this.agentLists.get(cwd);
    if (hit && Date.now() - hit.at < 60_000) return hit.list;
    // Waits for OpenCode's load of the folder (first answers take 2-5 s): never cut off (see brokenMcp); a callback that must not wait is not given one.
    // A failure drops the entry, so the next call (session open, resync, the chooser's retry) asks again.
    const list = this.server.request<OpenCodeAgent[]>("/agent", { directory: cwd, timeoutMs: 0 });
    this.agentLists.set(cwd, { at: Date.now(), list });
    list.catch(() => this.agentLists.delete(cwd));
    return list;
  }

  /**
   * `GET /config/providers` of `cwd`'s instance (none: the server's own folder), read once per provider set (`dropLimits` after a login or logout); `recent` (only with `recent: true`, for the Default) is read on every call.
   * Never cut off (see brokenState). A 499 disposes the folder's instance when no turn runs there and reads again.
   * `strict`: a failure rejects (models.list); else it gives an empty list and is read again next time.
   */
  providerList(cwd?: string, { strict = false, recent = false } = {}): Promise<ProviderList> {
    const key = cwd ?? "";
    let hit = this.providerLists.get(key);
    if (!hit) {
      const at = { ...(cwd && { directory: cwd }), timeoutMs: 0 };
      // The config's `model` names the Default. A failed `GET /config` gives the first provider default this time and is not cached: the next call reads again.
      let noConfig = false;
      const read = () => {
        noConfig = false;
        const config = this.server.request<{ model?: string; provider?: Record<string, unknown> }>("/config", at).catch(() => ((noConfig = true), undefined));
        return Promise.all([this.server.request<ProviderList>("/config/providers", at), config]).then(([list, c]) => ({
          ...list,
          ...(c?.model && { model: c.model }),
          ...(c?.provider && { configured: Object.keys(c.provider) }),
        }));
      };
      // Repaired and still 499: the break is not the folder's (ProviderStateBroken). A refused repair (busy, status read failed) says nothing about the server: the 499 stays as it is.
      const again = () => read().catch((e) => Promise.reject(brokenState(e) ? new ProviderStateBroken() : e));
      const mine: Promise<ProviderList> = (hit = read().catch(async (err) => (brokenState(err) && (await this.repairFolder(cwd)) ? again() : Promise.reject(err))));
      this.providerLists.set(key, mine);
      const drop = () => this.providerLists.get(key) === mine && this.providerLists.delete(key);
      mine.then(() => noConfig && drop(), drop);
    }
    // `recent` is read on every call, not cached: OpenCode reads `model.json` at each new session, and its own UI rewrites it on a model pick.
    const list = recent ? hit.then(async (l) => ({ ...l, recent: await this.recentModels() })) : hit;
    return strict ? list : list.catch(() => ({ providers: [] }));
  }
  /** The recent models of OpenCode's own UI (`model.json` in its state folder, `{recent: [{providerID, modelID}]}`); none when missing or unreadable. */
  private async recentModels(): Promise<{ providerID: string; modelID: string }[]> {
    const dir = await this.server.stateDir();
    const raw = dir ? await readFile(join(dir, "model.json"), "utf8").catch(() => undefined) : undefined;
    try {
      const recent = raw ? (JSON.parse(raw) as { recent?: unknown }).recent : undefined;
      return Array.isArray(recent) ? recent.filter((e): e is { providerID: string; modelID: string } => typeof e?.providerID === "string" && typeof e?.modelID === "string") : [];
    } catch {
      return [];
    }
  }
  /** Context window of `provider/model`; undefined when unknown. */
  async contextLimit(providerID: string, modelID: string, cwd?: string): Promise<number | undefined> {
    return (await this.providerList(cwd)).providers.find((p) => p.id === providerID)?.models[modelID]?.limit?.context;
  }
  /** The model OpenCode runs by default (see defaultOf). */
  async defaultModel(cwd?: string): Promise<{ providerID: string; modelID: string } | undefined> {
    const d = defaultOf(await this.providerList(cwd, { recent: true }));
    return d && { providerID: d.p.id, modelID: d.id };
  }
  /** The effort levels of a session model (`default` = the default model of OpenCode); none when it has no reasoning variants. */
  async effortLevels(model: string, cwd?: string): Promise<EffortLevel[]> {
    const r = await this.providerList(cwd, { recent: true });
    const [provider, ...rest] = model.split("/");
    return levelsOf(model === "default" ? defaultOf(r)?.m : r.providers.find((p) => p.id === provider)?.models[rest.join("/")]);
  }
  private readonly repairs = new Map<string, Promise<boolean>>();
  /** Folders found broken while a turn ran in them (not disposed then): what to tell the sessions once they are reloaded. */
  private readonly pendingReload = new Map<string, ((how: "reloaded" | "healthy") => void)[]>();
  reloadWhenIdle(cwd: string, done: (how: "reloaded" | "healthy") => void) {
    this.pendingReload.set(cwd, [...(this.pendingReload.get(cwd) ?? []), done]);
  }
  private flushReload(cwd: string, how: "reloaded" | "healthy") {
    const waiting = this.pendingReload.get(cwd);
    this.pendingReload.delete(cwd);
    waiting?.forEach((f) => f(how));
  }
  /** A turn of a session of the folder ended: a folder marked broken is reloaded now when it is still broken and nothing runs in it any more. */
  async folderIdle(cwd: string) {
    if (!this.pendingReload.has(cwd)) return;
    const broken = await this.server.request("/mcp", { directory: cwd, timeoutMs: 0 }).then(() => false, brokenState);
    // Healthy again (another path reloaded it, or OpenCode did): the notices say that. Else dispose now; busy: the next turn end tries again.
    if (!broken) this.flushReload(cwd, "healthy");
    else await this.repairFolder(cwd); // a successful repair flushes the notices
  }
  /** Disposes the folder's OpenCode instance (none: the server's own) so its MCP and provider state loads again (see brokenState); not while a session of the folder runs a turn in OpenCode (dispose cancels it). True when disposed. One at a time per folder. */
  repairFolder(cwd?: string): Promise<boolean> {
    const key = cwd ?? "";
    const running = this.repairs.get(key);
    if (running) return running;
    const directory = cwd && { directory: cwd };
    const run = (async () => {
      const status = await this.server.request<Record<string, { type: string }>>("/session/status", { ...directory });
      if (Object.values(status).some((s) => s.type !== "idle")) return false;
      await this.server.request("/instance/dispose", { method: "POST", ...directory, timeoutMs: 0 });
      this.commandLists.delete(key);
      this.providerLists.delete(key);
      // Whoever disposed it (another session's open or attach included): the sessions that wait for the reload hear of it.
      this.flushReload(key, "reloaded");
      return true;
    })()
      .catch(() => false)
      .finally(() => this.repairs.delete(key));
    this.repairs.set(key, run);
    return run;
  }
  private commandLists = new Map<string, { at: number; list: Promise<SlashCommand[]> }>();
  /** `GET /command` of a folder (built-ins, project and user commands, MCP prompts, skills), cached 60 s; dropped when the server restarts. */
  commands(cwd: string): Promise<SlashCommand[]> {
    return this.serverCommands(cwd).then((l) => withVisualize(l, !!this.visualizeOn?.()));
  }
  /** The list of `commands` without the daemon's `/visualize` (it follows the setting per call, this list is cached). */
  serverCommands(cwd: string): Promise<SlashCommand[]> {
    const hit = this.commandLists.get(cwd);
    if (hit && Date.now() - hit.at < 60_000) return hit.list;
    // Waits for OpenCode's MCP load of the folder: never cut off (see brokenState); a broken folder is reloaded and read once more.
    const read = () => this.server.request<{ name: string; description?: string; hints?: string[] }[]>("/command", { directory: cwd, timeoutMs: 0 });
    const list = read()
      .catch(async (err) => (brokenState(err) && (await this.repairFolder(cwd)) ? read() : Promise.reject(err)))
      .then((l) => [...LOCAL_COMMANDS, ...l.filter((c) => !LOCAL_NAMES.includes(c.name)).map((c) => ({ name: c.name, description: c.description ?? "", argumentHint: (c.hints ?? []).join(" ") }))]);
    this.commandLists.set(cwd, { at: Date.now(), list });
    list.catch(() => this.commandLists.delete(cwd));
    return list;
  }
  dropLimits = () => this.providerLists.clear();

  /** The agent each new session's create block was written for, until its OpenCodeSession takes it. */
  private created = new Map<string, string>();
  createdAs = (id: string) => {
    const agent = this.created.get(id);
    this.created.delete(id);
    return agent;
  };
  noteCreated = (id: string, rules: readonly Rule[]) => {
    const agent = agentOf(rules);
    if (agent) this.created.set(id, agent);
  };
  /** The rules `POST /session` gets for a new session in `mode` (`plan` = agent plan, mode default), else as agent `agent` (none: OpenCode's default agent). */
  block = async (mode: PermissionMode, cwd: string, agent?: string, always: Rule[] = []): Promise<Rule[]> => {
    // The list first: a folder whose agents cannot be read fails the create (the rules cannot be known), the default agent then reuses the list.
    const known = await this.agents(cwd);
    const as = mode === "plan" ? "plan" : (agent ?? (await this.defaultAgent(cwd)));
    const own = known.find((a) => a.name === as)?.permission ?? [];
    return modeBlock(mode === "plan" ? "default" : mode, always, denialsOf(own), { agent: as, ...(mode === "dontAsk" && { agentAsks: own.filter((a) => a.action === "ask") }) });
  };
}

/** The daemon's `/opencode-mcp` route (server.ts): its URL (undefined while the daemon does not listen), the bearer token of a session (made on first use), dropped at close. */
export type OpenCodeMcpRoute = { url: () => string | undefined; token: (id: string, server: McpServerKey) => string; drop: (id: string) => void };
export type OpenCodeEngine = OpenCodeEngineImpl;
export const createOpenCodeEngine = (server: OpenCodeServer, o: { onTitle?: (id: string, title: string) => void; mcp?: OpenCodeMcpRoute; visualizeOn?: () => boolean; onFork?: (forkId: string, link: { sessionId: string; callId: string; prefix: number }) => void; forksOf?: (id: string) => ForkLink[]; onInline?: (inlineId: string, link: { sessionId: string; callId: string; denied?: string[] }) => void; inlinesOf?: (id: string) => InlineLink[]; oneShot?: (r: OneShotRequest) => Promise<string>; autoModel?: () => string; autoOptions?: () => AutoOptions; autoLog?: DecisionLog; autoLogSettings?: () => { autoModeLog?: boolean }; shells?: OpenCodeShells } = {}): OpenCodeEngine => new OpenCodeEngineImpl(server, o.onTitle, o.mcp, o.visualizeOn, o.onFork, o.forksOf, o.onInline, o.inlinesOf, o.oneShot, o.autoModel, o.autoOptions, o.autoLog, o.autoLogSettings, o.shells);
