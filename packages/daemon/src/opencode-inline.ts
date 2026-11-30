// Inline task on OpenCode (GH-734, docs/spec.md "Inline tasks"): what the daemon reads of a child session's events (usage, turns, last text, files)
// and the request bodies it sends. The session side (child create, abort, waiting) is OpenCodeSession.inlineTask.
import { Denials, INLINE_OUTPUT_TOKENS, INLINE_TEXT_CHARS, stepLine, type InlineBuiltin, type InlineResult, type InlineSpec } from "./inline-types.ts";
import { errorText, type OpenCodeError } from "./opencode-errors.ts";
import { mapTool, REJECTED, type OpenCodeMessage, type OpenCodePart } from "./opencode-parts.ts";
import type { Rule } from "./opencode-engine.ts";
import { wild } from "./opencode-shared.ts";

type Payload = { type: string; properties: Record<string, any> };

/** The system text of the child: the engine appends it to OpenCode's own prompt (OpenCode keeps its base prompt and AGENTS.md). */
export const INLINE_SYSTEM =
  "You run one delegated task. Use only the tools you have. Do not ask the user questions. Reply with only the result of the task, short and exact.";

/** The permission of each built-in on OpenCode 1 (1.19.5 checks and hides the `write` tool as `edit`, so Write and Edit grant both). */
const BUILTIN: Record<InlineBuiltin, string> = { Bash: "bash", Read: "read", Write: "edit", Edit: "edit", Grep: "grep", Glob: "glob" };
/** OpenCode names an MCP tool `<server>_<tool>` with every other character of both replaced by `_`. */
export const clean = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, "_");

/** OpenCode's tool key of an MCP grant (both versions): `mcp__<server>__<tool>` = that tool, a server name = all its tools (`<server>_*`). */
export const mcpToolKey = (grant: string) => {
  const one = /^mcp__(.+?)__(.+)$/.exec(grant);
  return one ? `${clean(one[1]!)}_${clean(one[2]!)}` : `${clean(grant)}_*`;
};

/** The literal start of a permission pattern (up to its first `*` or `?`). */
const head = (pattern: string) => pattern.split(/[*?]/, 1)[0]!;
/** A wildcard rule and a server grant (`jira_*`) can match one tool (`*_delete`, `jira_*_delete`): their literal starts agree. Errs towards overlap. */
const overlaps = (rule: string, grant: string) => /[*?]/.test(rule) && (head(rule).startsWith(head(grant)) || head(grant).startsWith(head(rule)));

/**
 * The parent's rules (`base`, in order) applied to the granted permissions only (both versions; `key` reads a rule's permission, `act` its action, `as` sets
 * its permission). Patterns match as OpenCode's (`wild`). A rule for a grant, or for part of a granted server (`jira_create_issue ask` under a `jira_*`
 * grant), applies as it is; a wildcard rule wider than a grant (`*`, `ba*`, `jira_* deny` under `jira_get_issue`) applies to each grant it matches. A
 * wildcard rule that partly overlaps a server grant (`*_delete deny` under `jira_*`): a deny applies as it is (it opens nothing), an ask applies to the
 * whole grant, followed again by the denials before it inside that grant (it asks more, opens nothing, loses no deny), an allow is dropped. Every other rule is dropped, so no rule opens a tool that was not granted.
 */
export function grantedRules<R>(granted: readonly string[], mcp: readonly string[], base: readonly R[], { key, act, as }: { key: (r: R) => string; act: (r: R) => string; as: (r: R, k: string) => R }): R[] {
  const out: R[] = [];
  for (const r of base) {
    const k = key(r);
    if (granted.includes(k) || mcp.some((g) => wild(g, k))) {
      out.push(r);
      continue;
    }
    // One rule can match a grant fully (`*_get*` and `gh_get_issue`) and partly overlap a server grant (`jira_*`): both apply.
    const wider = granted.filter((g) => wild(k, g));
    out.push(...wider.map((g) => as(r, g)));
    const partly = mcp.filter((g) => !wider.includes(g) && overlaps(k, g));
    if (partly.length) {
      if (act(r) === "deny") out.push(r);
      else if (act(r) === "ask")
        for (const g of partly) {
          // The ask covers the whole server: the denials inside it that came before hold again after it (last match wins).
          const inside = out.filter((d) => act(d) === "deny" && (wild(g, key(d)) || wild(key(d), g) || overlaps(key(d), g)));
          out.push(as(r, g), ...inside);
        }
    }
  }
  return out;
}

/**
 * The child's session rules on OpenCode 1: everything denied (OpenCode then hides the tool), each granted MCP server or tool allowed (OpenCode asks an
 * unmatched permission), then the parent's rules for the grants (`base`: the agent's rules, then the parent's mode block). Last match wins, so the parent's
 * asks and denials hold. Sent at the child's create; never as the prompt's `tools` map: OpenCode 1 turns that map into allow rules that replace the
 * session's rules, so a granted tool would run without the ask of the parent's mode (GH-1098).
 */
export function inlinePermission(spec: Pick<InlineSpec, "tools" | "mcp">, base: readonly Rule[]): Rule[] {
  const mcp = [...new Set(spec.mcp.map(mcpToolKey))];
  const granted = [...new Set([...spec.tools.map((t) => BUILTIN[t]), ...mcp])];
  return [
    { permission: "*", pattern: "*", action: "deny" },
    ...mcp.map((permission): Rule => ({ permission, pattern: "*", action: "allow" })),
    ...grantedRules(granted, mcp, base, { key: (r) => r.permission, act: (r) => r.action, as: (r, permission) => ({ ...r, permission }) }),
  ];
}

export type InlineCap = "turns" | "tokens";

/** Reads the events of one child session. */
export class InlineCollector {
  private readonly roles = new Map<string, string>();
  private readonly texts = new Map<string, { messageId: string; text: string }>();
  private readonly steps = new Map<string, OpenCodePart & { reason?: string }>();
  private readonly files = new Set<string>();
  private readonly calls = new Map<string, { tool: string; input: Record<string, unknown> }>();
  /** The steps the user or a rule denied. */
  readonly denials = new Denials();
  private model: string | undefined;
  /** Set by `session.idle` of the child. */
  idle = false;
  /** Set by a `session.error` of the child (an abort is none). */
  error: string | undefined;

  constructor(private readonly sessionId: string) {}

  feed(e: Payload) {
    const p = e.properties;
    switch (e.type) {
      case "message.updated": {
        const info = p.info as OpenCodeMessage["info"] & { sessionID?: string };
        if (info.sessionID !== this.sessionId) return;
        this.roles.set(info.id, info.role);
        if (info.role === "assistant" && info.providerID && info.modelID) this.model = `${info.providerID}/${info.modelID}`;
        return;
      }
      case "message.part.updated": {
        const part = p.part as OpenCodePart & { reason?: string };
        if (part.sessionID !== this.sessionId) return;
        if (part.type === "text" && part.messageID && !part.synthetic && !part.ignored) this.texts.set(part.id, { messageId: part.messageID, text: part.text ?? "" });
        else if (part.type === "step-finish") this.steps.set(part.id, part);
        else if (part.type === "tool" && part.callID && part.state) {
          this.calls.set(part.callID, { tool: part.tool ?? "", input: part.state.input ?? this.calls.get(part.callID)?.input ?? {} });
          // The error OpenCode stores for a refused call (a user's Deny is noted by the session when it replies).
          if (part.state.status === "error" && REJECTED.test(part.state.error ?? "")) this.deny(part.callID);
        }
        if (part.type === "tool" && part.state?.status === "completed" && (part.tool === "edit" || part.tool === "write")) {
          const file = part.state.input?.filePath;
          if (typeof file === "string") this.files.add(file);
        }
        return;
      }
      case "message.part.delta": {
        const t = this.texts.get(p.partID);
        if (t && p.field === "text") this.texts.set(p.partID, { ...t, text: t.text + p.delta });
        return;
      }
      case "session.idle":
        if (p.sessionID === this.sessionId) this.idle = true;
        return;
      case "session.error":
        if (p.sessionID !== this.sessionId || p.error?.name === "MessageAbortedError") return;
        this.error = errorText(p.error as OpenCodeError, { ...(this.model && { model: this.model }) });
    }
  }

  /** The last `n` step lines (`Bash: npm test`): the calls the run made, newest last. */
  stepLines(n = 5): string[] {
    return [...this.calls.values()].slice(-n).map((c) => {
      const { tool, input } = mapTool(c.tool, c.input);
      return stepLine(tool, input);
    });
  }
  /** Call `callId` was denied: listed as its card line (`Bash: rm x`). */
  deny(callId: string) {
    const c = this.calls.get(callId);
    if (!c) return;
    const { tool, input } = mapTool(c.tool, c.input);
    this.denials.add(callId, stepLine(tool, input));
  }
  get turns() {
    return this.steps.size;
  }
  tokens() {
    const t = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    for (const s of this.steps.values()) {
      t.input += s.tokens?.input ?? 0;
      t.output += (s.tokens?.output ?? 0) + (s.tokens?.reasoning ?? 0);
      t.cacheRead += s.tokens?.cache?.read ?? 0;
      t.cacheWrite += s.tokens?.cache?.write ?? 0;
    }
    return t;
  }
  cost() {
    let c = 0;
    for (const s of this.steps.values()) c += s.cost ?? 0;
    return c;
  }
  filesChanged() {
    return [...this.files];
  }
  /** The last assistant text (the answer), "" when none came. */
  text() {
    const last = [...this.texts.values()].reverse().find((t) => this.roles.get(t.messageId) === "assistant" && t.text);
    return last?.text ?? "";
  }
  modelName(fallback: string) {
    return this.model ?? fallback;
  }
  /** A cap the run is over: the step that just ended did not stop the model, and turns or output tokens reached the limit. */
  cap(maxTurns = Infinity): InlineCap | undefined {
    const last = [...this.steps.values()].at(-1);
    if (!last || last.reason === "stop") return;
    if (this.turns >= maxTurns) return "turns";
    if (this.tokens().output >= INLINE_OUTPUT_TOKENS) return "tokens";
  }
}

/** The tail of `text` that fits the result. */
export const clip = (text: string): Pick<InlineResult, "text" | "truncated"> =>
  text.length > INLINE_TEXT_CHARS ? { text: text.slice(-INLINE_TEXT_CHARS), truncated: true } : { text };

/** The text of the last assistant message of a stored child session (the fallback when its events were missed). */
export function lastAssistantText(messages: readonly OpenCodeMessage[]): string {
  for (const m of [...messages].reverse()) {
    if (m.info.role !== "assistant") continue;
    const t = m.parts.filter((p) => p.type === "text" && !p.synthetic && !p.ignored).map((p) => p.text ?? "").join("");
    if (t) return t;
  }
  return "";
}
