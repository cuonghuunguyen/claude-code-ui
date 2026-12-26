// Assistant tools of slice "debug-feedback" (docs/spec.md "Assistant: debug and feedback"): logs_read, health, feedback_draft.
// Everything that leaves a tool is redacted; lines and text that name a Project without Assistant access never leave.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, platform, release } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import { LOCAL_SIDE } from "@claude-ui/protocol";
import { claudeBin } from "../claude-bin.ts";
import { ToolError } from "../daemon-mcp.ts";
import { cutText, wellFormed } from "../log-buffer.ts";
import { redact } from "../plugins.ts";
import type { AssistantTool, AssistantToolSet } from "./tools.ts";

export const FEEDBACK_REPO = "https://github.com/cuonghuunguyen/claude-code-ui";
export const MAX_URL = 6000;
const MAX_LINES = 500;
const DEFAULT_LINES = 100;
const DIAGNOSTIC_LINES = 30;
const TITLE_MAX = 200;
const STATUS_MS = 5000;

const TOKEN_PATTERNS = [
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g,
];
const QR_ROW = /[▀▄█▌▐]/;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The version of the Agent SDK this daemon runs, from its package.json (the package does not export it). */
function sdkVersion(): string | undefined {
  try {
    let dir = dirname(createRequire(import.meta.url).resolve("@anthropic-ai/claude-agent-sdk"));
    for (let i = 0; i < 4; i++, dir = dirname(dir)) {
      const file = join(dir, "package.json");
      if (!existsSync(file)) continue;
      const pkg = JSON.parse(readFileSync(file, "utf8")) as { name?: string; version?: string };
      if (pkg.name === "@anthropic-ai/claude-agent-sdk") return pkg.version;
    }
  } catch {}
  return undefined;
}

export const debugTools: AssistantToolSet = (deps, access) => {
  const home = homedir();

  /** Folders the Assistant has no access to (Projects and their worktrees), longest first. Asked on every call: access changes at any time. */
  async function closedPaths(): Promise<string[]> {
    const out = new Set<string>();
    for (const project of deps.projects.list([])) {
      if (access.levelOf(project) === "full") continue;
      out.add(project);
      try {
        for (const w of (await deps.worktreesOf(project)) ?? []) out.add(w.path);
      } catch {}
    }
    return [...out].filter(Boolean).sort((a, b) => b.length - a.length);
  }
  const variants = (p: string) => {
    const all = [p, p.replace(/\//g, "\\"), p.replace(/\\/g, "/")];
    return [...all, ...all.filter((v) => home.length > 1 && v.startsWith(home)).map((v) => `~${v.slice(home.length)}`)];
  };
  const names = () => [...new Set(deps.sides?.list().filter((s) => s.id !== LOCAL_SIDE).flatMap((s) => [s.label, s.id]).filter((n) => n.length >= 3))].sort((a, b) => b.length - a.length);

  /** Removes what must not leave: secrets, tokens, emails, IPs, the home folder, the names of other machines. */
  function scrub(text: string): string {
    let t = redact(text);
    for (const v of deps.secretValues()) if (v.length >= 4) t = t.split(v).join("[redacted]");
    for (const re of TOKEN_PATTERNS) t = t.replace(re, "[redacted]");
    t = t
      .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[redacted]")
      .replace(/([?&#]token=)[^&\s"']+/gi, "$1[redacted]")
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, "alice@example.com")
      .replace(/\b[\w.-]+@[A-Za-z][\w-]*\b(?!\.[A-Za-z])/g, "user@host")
      .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "0.0.0.0");
    for (const h of variants(home)) if (h.length > 1) t = t.split(h).join("~");
    t = t.replace(/(?:\/Users|\/home)\/[^/\s"']+|[A-Za-z]:\\Users\\[^\\\s"']+/g, "~");
    for (const n of names()) t = t.replace(new RegExp(escapeRe(n), "gi"), "host");
    return t;
  }
  /** A log line is dropped when it names a folder without access. */
  const withVariants = (closed: string[]) => closed.flatMap(variants);
  const mentions = (line: string, closed: string[]) => closed.some((p) => line.includes(p));
  /** Free text from the Assistant: a path without access becomes `<project>`, the rest of that path goes with it. */
  const maskClosed = (text: string, closed: string[]) => closed.reduce((t, p) => t.replace(new RegExp(`${escapeRe(p)}[^\\s"'\`)\\]>,;]*`, "g"), "<project>"), text);

  /** The kept lines, newest `n`, redacted; lines of closed projects dropped (counted). */
  async function logLines(n: number, grep?: RegExp) {
    const closed = withVariants(await closedPaths());
    const raw = deps.logs.lines();
    const kept: string[] = [];
    let omitted = 0;
    for (let i = raw.length - 1; i >= 0 && kept.length < n; i--) {
      const line = raw[i]!;
      // The start-up QR code encodes the pairing URL with the daemon token: never shown, not counted.
      if (QR_ROW.test(line)) continue;
      if (mentions(line, closed)) {
        omitted++;
        continue;
      }
      const clean = scrub(wellFormed(line));
      if (grep && !grep.test(clean)) continue;
      kept.unshift(clean);
    }
    return { lines: kept, omitted };
  }

  async function engines() {
    return Promise.all(
      deps.catalogues.all.filter((c) => !c.off?.()).map(async (c) => {
        const status = c.requests?.["opencode.status"];
        const row: Record<string, unknown> = { engine: c.entry().engine };
        if (!status) return row;
        try {
          const s = await new Promise<Record<string, unknown>>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("timeout")), STATUS_MS);
            timer.unref?.();
            status({ type: "opencode.status", reqId: "assistant" } as never, (r) => (clearTimeout(timer), resolve(r as Record<string, unknown>)), (code, message) => (clearTimeout(timer), reject(new Error(`${code}: ${message}`)))).catch(reject);
          });
          const { state, version, message } = s as { state?: string; version?: string; message?: string };
          Object.assign(row, { ...(state && { state }), ...(version && { version }), ...(message && { message: cutText(scrub(message), 300) }) });
        } catch (e) {
          row.error = cutText(scrub((e as Error).message), 300);
        }
        return row;
      }),
    );
  }

  const health: AssistantTool = {
    name: "health",
    description: "Check this claude-ui install: version (and whether the running build is stale), Agent SDK, Claude CLI, engines, Sides and the user's MCP servers.",
    shape: {},
    permission: "allow",
    run: async (ctx) => {
      let cli: { path: string } | { missing: string };
      try {
        cli = { path: scrub(claudeBin()) };
      } catch (e) {
        cli = { missing: (e as Error).message };
      }
      const live = deps.sessions.get(ctx.sessionId)?.claudeQuery();
      let mcp: unknown = { note: "Not checked: the Assistant has no running Claude process yet." };
      if (live) {
        try {
          const r = (await deps.config.mcp({ type: "mcp.list", reqId: "assistant", cwd: deps.assistantDir } as never, deps.assistantDir, live)) as { servers?: { name: string; status: string }[] };
          mcp = { servers: (r.servers ?? []).map((s) => ({ name: s.name, status: s.status })) };
        } catch (e) {
          mcp = { error: cutText(scrub((e as Error).message), 300) };
        }
      }
      const stale = deps.buildInfo?.stale();
      return {
        version: deps.buildInfo?.version ?? "unknown",
        ...(stale && { staleNote: stale }),
        sdk: sdkVersion() ?? "unknown",
        cli,
        platform: `${platform()} ${release()}`,
        node: process.version,
        engines: await engines(),
        sides: (deps.sides?.list() ?? []).filter((s) => s.id !== LOCAL_SIDE).map((s) => ({ state: s.state, ...(s.message && { message: cutText(scrub(s.message), 300) }) })),
        mcp,
      };
    },
  };

  const logs_read: AssistantTool = {
    name: "logs_read",
    description: `The last lines the claude-ui daemon wrote to its console (kept in memory since it started), redacted: home folder shown as ~, tokens, emails and IPs removed. Lines that name a Project without Assistant access are left out (counted in "omitted"). Up to ${MAX_LINES} lines (default ${DEFAULT_LINES}).`,
    shape: { lines: z.number().int().min(1).max(MAX_LINES).optional(), grep: z.string().min(1).max(200).optional().describe("Only lines matching this regular expression (case-insensitive)") },
    permission: "allow",
    run: async (_ctx, a: { lines?: number; grep?: string }) => {
      let re: RegExp | undefined;
      try {
        re = a.grep ? new RegExp(a.grep, "i") : undefined;
      } catch {
        throw new ToolError("grep is not a valid regular expression");
      }
      const r = await logLines(a.lines ?? DEFAULT_LINES, re);
      return { lines: r.lines, ...(r.omitted && { omitted: r.omitted }) };
    },
  };

  const feedback_draft: AssistantTool = {
    name: "feedback_draft",
    description: `Prepare a bug report or feature request for claude-ui as a link to a pre-filled GitHub "new issue" page. Nothing is sent or created: the user opens the link, reads it and submits it. Give the link to the user. The text is redacted (home folder, tokens, emails, IPs) and never includes content of a Project without Assistant access. With diagnostics (default) the body ends with version, platform, engines and the last ${DIAGNOSTIC_LINES} log lines. The whole link is at most ${MAX_URL} characters; "truncated" says text was cut.`,
    shape: {
      kind: z.enum(["bug", "feature"]),
      title: z.string().min(1).max(TITLE_MAX * 2),
      body: z.string().max(20_000),
      diagnostics: z.boolean().optional().describe("Add the diagnostics block (default true)"),
    },
    permission: "allow",
    run: async (_ctx, a: { kind: "bug" | "feature"; title: string; body: string; diagnostics?: boolean }) => {
      const closed = await closedPaths();
      const clean = (t: string) => scrub(maskClosed(wellFormed(t), withVariants(closed)));
      const title = cutText(clean(a.title).replace(/\s+/g, " ").trim(), TITLE_MAX) || "Feedback";
      let text = clean(a.body).trim();
      let logs = a.diagnostics === false ? undefined : (await logLines(DIAGNOSTIC_LINES)).lines;
      let info = a.diagnostics === false ? undefined : await diagnosticInfo();
      const labels = a.kind === "bug" ? "bug" : "enhancement";
      const compose = () => (info ? `${text}${text ? "\n\n" : ""}<details><summary>Diagnostics</summary>\n\n\`\`\`\n${info}${logs?.length ? `\n\nLast log lines:\n${logs.join("\n")}` : ""}\n\`\`\`\n\n</details>` : text);
      const link = (body: string) => `${FEEDBACK_REPO}/issues/new?title=${encodeURIComponent(title)}&labels=${labels}&body=${encodeURIComponent(body)}`;
      let truncated = false;
      let body = compose();
      // Each pass makes the link shorter or gives something up, so it ends: log lines, then the end of the text, then the diagnostics.
      while (link(body).length > MAX_URL) {
        truncated = true;
        if (logs?.length) logs = logs.slice(Math.ceil(logs.length / 4));
        else if (text.length > 0) text = text.length <= 8 ? "" : `${cutText(text, Math.floor(text.length * 0.8)).replace(/…$/, "").trimEnd()}…`;
        else if (info) info = undefined;
        else break;
        body = compose();
      }
      return { url: link(body), title, body, ...(truncated && { truncated: true }) };
    },
  };

  /** Version, platform and engines as plain lines (no Sides, no paths): the diagnostics block of a report. */
  async function diagnosticInfo() {
    const rows = await engines();
    const sdk = sdkVersion();
    const stale = deps.buildInfo?.stale();
    return [
      `claude-ui: ${deps.buildInfo?.version ?? "unknown"}${stale ? ` (${scrub(stale)})` : ""}`,
      `platform: ${platform()} ${release()}, node ${process.version}`,
      ...(sdk ? [`agent sdk: ${sdk}`] : []),
      `engines: ${rows.map((r) => `${r.engine}${r.state ? ` (${r.state})` : ""}`).join(", ")}`,
    ].join("\n");
  }

  return [logs_read, health, feedback_draft];
};
