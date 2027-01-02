// Assistant tools of slice "help" (docs/spec.md "Assistant: help"): the built-in claude-ui docs, opening a place of the app for the
// user, and a read-only check of the setup. None reads project content: a no-access project is only named or opened, never described.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { CodexAccountResult, ServerMessage } from "@claude-ui/protocol";
import { claudeBin } from "../claude-bin.ts";
import { ToolError } from "../daemon-mcp.ts";
import type { EngineRequest } from "../engine-catalogue.ts";
import { sideScopeOf } from "./side-scope.ts";
import type { AssistantTool, AssistantToolSet } from "./tools.ts";

const UNKNOWN = "unknown project or session";

/** One help_read page. */
export const HELP_PAGE = 16_000;
const SECTIONS = ["guide", "features", "reference"] as const;
const TOPIC = /^(guide|features|reference)\/[A-Za-z0-9_-]+$/;

/**
 * The docs folder: `CLAUDE_UI_DOCS_DIR`, else `docs/` next to the bundled cli.js (dist/docs, copied by the build), else the repo's
 * `docs/site` (a source checkout). undefined when none exists.
 */
export function docsRoot(env: NodeJS.ProcessEnv = process.env, here = import.meta.url): string | undefined {
  const base = dirname(fileURLToPath(here));
  const candidates = [env.CLAUDE_UI_DOCS_DIR, join(base, "docs"), join(base, "..", "..", "..", "..", "docs", "site")];
  return candidates.find((p): p is string => !!p && SECTIONS.some((s) => existsSync(join(p, s))));
}

/** A page without its front matter and image lines (the model cannot see them; they cost tokens). */
export function pageText(raw: string): { title: string; text: string } {
  const front = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(raw);
  const body = (front ? raw.slice(front[0].length) : raw).replace(/^!\[[^\]]*\]\([^)]*\)\s*$/gm, "").replace(/<!--[\s\S]*?-->/g, "").replace(/\n{3,}/g, "\n\n").trim();
  const title = /^title:\s*(.+)$/m.exec(front?.[1] ?? "")?.[1]?.trim().replace(/^["']|["']$/g, "") ?? /^#\s+(.+)$/m.exec(body)?.[1]?.trim();
  return { title: title ?? "", text: body };
}

/** A CLI login is stored: `.credentials.json` in the Claude config dir, or an `oauthAccount` in `.claude.json` (only the key is looked at, never a token). */
export function cliLoggedIn(env: NodeJS.ProcessEnv = process.env, home = homedir()): boolean {
  const dir = env.CLAUDE_CONFIG_DIR || join(home, ".claude");
  if (existsSync(join(dir, ".credentials.json"))) return true;
  try {
    const raw = readFileSync(env.CLAUDE_CONFIG_DIR ? join(dir, ".claude.json") : join(home, ".claude.json"), "utf8");
    return !!(JSON.parse(raw) as { oauthAccount?: unknown }).oauthAccount;
  } catch {
    return false;
  }
}

type Topic = { topic: string; title: string };
/** Every topic of the docs folder: `<section>/<page>`, sorted. */
export function topicsOf(root: string): Topic[] {
  return SECTIONS.flatMap((s) => {
    let names: string[] = [];
    try {
      names = readdirSync(join(root, s)).filter((f) => f.endsWith(".md"));
    } catch {}
    return names.sort().map((f) => {
      const id = f.slice(0, -3);
      let title = id;
      try {
        title = pageText(readFileSync(join(root, s, f), "utf8")).title || id;
      } catch {}
      return { topic: `${s}/${id}`, title };
    });
  });
}

/** Cuts at a line end when one is near the end of the page. */
const pageEnd = (text: string, from: number) => {
  if (from + HELP_PAGE >= text.length) return text.length;
  const nl = text.lastIndexOf("\n", from + HELP_PAGE);
  return nl > from + HELP_PAGE / 2 ? nl + 1 : from + HELP_PAGE;
};

type Step = { step: string; ok: boolean; detail: string; fix?: string };

export const helpTools: AssistantToolSet = (deps) => {
  const needDocs = () => {
    const root = docsRoot();
    if (!root) throw new ToolError("The built-in docs are not installed with this build.");
    return root;
  };

  /** Where a `ui_open` session argument points: a session of this computer, else of a Side (an optional `<side>:` prefix names it). The clients get the bare id; `side` is the Side's label. */
  async function sessionTarget(arg: string): Promise<{ sessionId: string; side?: string }> {
    if (await deps.sessions.locate(arg)) return { sessionId: arg };
    const scope = sideScopeOf(deps);
    const pre = scope.sidePrefix(arg);
    const id = pre?.rest ?? arg;
    if (!id || (pre && (await deps.sessions.locate(id)))) throw new ToolError(UNKNOWN);
    const at = await scope.sessionSideOf(id);
    if (at === null) throw new ToolError("More than one Side has this session id: open it from the sidebar.");
    const notRunning = (label: string) => new ToolError(`${label} is not running: connect it with side_connect, then retry.`);
    if (!at) throw pre && pre.sides.every((x) => !x.ready) ? notRunning(pre.sides.map((x) => x.side).join(" and ")) : new ToolError(UNKNOWN);
    if (pre && !pre.sides.some((x) => x.sideId === at.sideId)) throw new ToolError(UNKNOWN);
    if (!at.ready) throw notRunning(at.side);
    return { sessionId: id, side: at.side };
  }

  /** Where a `ui_open` project argument points: a Project of this computer by name or path. */
  async function projectPath(arg: string) {
    const list = await deps.sessions.list();
    const own = list.projects.filter((p) => !deps.sideOf(p));
    const asPath = arg.startsWith("/") || /^[A-Za-z]:[\\/]/.test(arg);
    const hits = asPath ? own.filter((p) => (deps.real(p) ?? p) === (deps.real(arg) ?? arg)) : own.filter((p) => p.split(/[\\/]/).filter(Boolean).pop() === arg);
    if (hits.length > 1) throw new ToolError(`Several projects are named ${arg}: give the path (${hits.join(", ")})`);
    if (!hits[0]) throw new ToolError(UNKNOWN);
    return hits[0];
  }

  /** The answer of the catalogue that takes `type`; undefined when its Engine is off. */
  async function askEngine<T>(type: "opencode.status" | "codex.status" | "codex.account"): Promise<T | undefined> {
    const request = deps.catalogues.all.filter((c) => !c.off?.()).map((c) => c.requests?.[type]).find((r): r is EngineRequest => !!r);
    if (!request) return undefined;
    let result: unknown;
    let failed: string | undefined;
    await request({ type } as Parameters<EngineRequest>[0], (r) => (result = r), (_code, message) => (failed = message));
    if (failed) throw new Error(failed);
    return result as T;
  }
  type Status = { state?: string; version?: string; message?: string };

  /** What Codex still needs from the user; undefined while it is off. `codex.account` without `start` starts nothing. No e-mail goes to the model. */
  async function codexStep(): Promise<Step | undefined> {
    const step = "codex";
    try {
      const s = await askEngine<Status>("codex.status");
      if (!s) return undefined;
      if (s.state === "missing") return { step, ok: false, detail: s.message ?? "Codex is not installed.", fix: "Install Codex or set its path in Settings › Engines › Codex, or turn Codex off there." };
      if (s.state === "old") return { step, ok: false, detail: s.message ?? "Codex is too old.", fix: "Update Codex, or see its state in Settings › Engines › Codex." };
      if (s.state === "failed") return { step, ok: false, detail: s.message ?? "Codex failed.", fix: "See its state in Settings › Engines › Codex." };
      const name = `Codex ${s.version ?? ""}`.trim();
      const state = (await askEngine<CodexAccountResult>("codex.account"))?.account?.state ?? "stopped";
      if (state === "signedOut") return { step, ok: false, detail: `${name} runs but is not signed in.`, fix: "Sign in in Settings › Engines › Codex." };
      if (state === "stopped") return { step, ok: true, detail: `${name} is installed. Its login is checked once it runs.` };
      if (state === "provider") return { step, ok: true, detail: `${name} runs. Its model provider needs no login of Codex.` };
      return { step, ok: true, detail: `${name} runs and is signed in.` };
    } catch (e) {
      return { step, ok: false, detail: (e as Error).message, fix: "See its state in Settings › Engines › Codex." };
    }
  }

  const tools: AssistantTool[] = [
    {
      name: "help_topics",
      description: "List the built-in claude-ui docs (guide, features, reference): one `topic` id and title per page. Read a page with help_read. Use these docs before answering how claude-ui works; do not answer from memory.",
      shape: {},
      permission: "allow",
      run: async () => ({ topics: topicsOf(needDocs()) }),
    },
    {
      name: "help_read",
      description: `Read one built-in docs page (a \`topic\` of help_topics) as text, ${HELP_PAGE} characters per call; \`next\` is the offset of the next page.`,
      shape: { topic: z.string().max(100), offset: z.number().int().min(0).optional() },
      permission: "allow",
      alwaysLoad: true,
      run: async (_ctx, a: { topic: string; offset?: number }) => {
        const root = needDocs();
        // Only a listed topic is read: the id never reaches the file system unchecked.
        const known = TOPIC.test(a.topic) && topicsOf(root).find((t) => t.topic === a.topic);
        if (!known) throw new ToolError(`Unknown topic ${a.topic}: call help_topics for the list.`);
        const { text } = pageText(readFileSync(join(root, `${a.topic}.md`), "utf8"));
        const from = Math.min(a.offset ?? 0, text.length);
        const end = pageEnd(text, from);
        return { topic: known.topic, title: known.title, text: text.slice(from, end), offset: from, total: text.length, ...(end < text.length && { next: end }) };
      },
    },
    {
      name: "ui_open",
      description:
        "Open a place of the app for the user (all their open claude-ui windows): Settings (optional `section`: a group id such as appearance, general, layout, sessions, orchestration, engines, jira, files, sides, launcher, help; the older section ids keyboard, notifications, addons, account, opencode also work), one session, the Focus tab, or the Project settings of a project. A session of a Side (WSL, Docker, SSH) opens by its id, bare or with a `<side>:` prefix (the Side's id or label from sides_list); the reply names the Side. It only opens the view: it shows you nothing, so tell the user what they will see. A project or session without Assistant access is opened the same way; its content is never returned.",
      shape: {
        target: z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("settings"), section: z.string().max(40).optional() }),
          z.object({ kind: z.literal("session"), sessionId: z.string().min(1).max(300) }),
          z.object({ kind: z.literal("focus") }),
          z.object({ kind: z.literal("projectSettings"), project: z.string().max(1000) }),
        ]),
      },
      permission: "allow",
      run: async (_ctx, { target }: { target: Extract<ServerMessage, { type: "assistant.open" }>["target"] }) => {
        let t = target;
        let side: string | undefined;
        if (t.kind === "session") {
          const r = await sessionTarget(t.sessionId);
          t = { kind: "session", sessionId: r.sessionId };
          side = r.side;
        }
        if (t.kind === "projectSettings") t = { kind: "projectSettings", project: await projectPath(t.project) };
        deps.broadcast({ type: "assistant.open", target: t });
        return { opened: deps.clients(), ...(side && { side }) };
      },
    },
    {
      name: "setup_check",
      description: "Check the claude-ui setup without running a turn: the Claude CLI, the login and account, a first project, the other engines, Sides. Each step has `ok`, a `detail` and, when not ok, a `fix` to tell the user. Run it first when the user says something does not work.",
      shape: {},
      permission: "allow",
      run: async () => {
        const steps: Step[] = [];
        try {
          claudeBin();
          steps.push({ step: "claude_cli", ok: true, detail: "The Claude CLI of the Agent SDK is installed." });
        } catch (e) {
          steps.push({ step: "claude_cli", ok: false, detail: (e as Error).message, fix: "Reinstall claude-ui (npm install -g claude-ui) so the Claude CLI package for this platform is installed." });
        }
        const acc = deps.claudeAccount();
        const loggedIn = acc.envToken || acc.kind === "token" || acc.cliLogin;
        steps.push(
          loggedIn
            ? { step: "login", ok: true, detail: acc.envToken ? "A Claude token is set in the daemon environment." : acc.kind === "token" ? `The token account ${acc.name ?? ""} is selected.`.replace("  ", " ") : "The CLI login of this computer is present." }
            : { step: "login", ok: false, detail: "No Claude login was found.", fix: "Run `claude` in a terminal and sign in with /login, or add a token account in Settings > Engines." },
        );
        steps.push({ step: "account", ok: true, detail: acc.kind === "token" ? `Sessions run on the token account ${acc.name ?? ""}.`.replace("  ", " ") : acc.kind === "cli" ? "Sessions run on the CLI login." : "Sessions run on the default account." });
        const list = await deps.sessions.list();
        const own = list.projects.filter((p) => !deps.sideOf(p));
        steps.push(own.length ? { step: "first_project", ok: true, detail: `${own.length} project${own.length === 1 ? "" : "s"} added.` } : { step: "first_project", ok: false, detail: "No project is added.", fix: "Open a folder from the + of the sidebar (a git repository works best)." });
        try {
          const oc = await askEngine<Status>("opencode.status");
          if (!oc) steps.push({ step: "opencode", ok: true, detail: "OpenCode is off (optional)." });
          else if (oc.state === "missing") steps.push({ step: "opencode", ok: true, detail: "OpenCode is not installed (optional).", fix: "Only needed for OpenCode sessions: install OpenCode or set its path in Settings > Engines." });
          else if (oc.state === "old" || oc.state === "failed") steps.push({ step: "opencode", ok: false, detail: oc.message ?? `OpenCode is ${oc.state}.`, fix: "Update OpenCode or restart it in Settings > Engines." });
          else steps.push({ step: "opencode", ok: true, detail: `OpenCode ${oc.version ?? ""} is ${oc.state ?? "available"}.`.replace("  ", " ") });
        } catch (e) {
          steps.push({ step: "opencode", ok: false, detail: (e as Error).message, fix: "Restart OpenCode in Settings > Engines." });
        }
        const codex = await codexStep();
        if (codex) steps.push(codex);
        const sides = deps.sides?.list() ?? [];
        const bad = sides.filter((s) => s.state === "error");
        steps.push(
          !sides.length ? { step: "sides", ok: true, detail: "No Sides configured (optional)." } : bad.length ? { step: "sides", ok: false, detail: `${bad.map((s) => `${s.label}: ${s.message ?? "error"}`).join("; ")}`, fix: "Open Settings > Sides and read the message of the Side." } : { step: "sides", ok: true, detail: sides.map((s) => `${s.label} ${s.state}`).join(", ") },
        );
        return { steps };
      },
    },
  ];
  return tools;
};
