// The replies every scene shares (a scene's own `replies` win), built from the scene's data. Handed to the fake daemon (packages/web/src/fake-client.ts).
import type { AddonsListResult, ArtifactsResult, EditsResult, FsSearchResult, GitReposResult, GitDiffResult, ListResult, ModelsResult, SettingsResult } from "@claude-ui/protocol";
import type { FakeDaemon } from "../../../packages/web/src/fake-client.ts";
import { ASSISTANT, fileAfter, fileBefore, listDir, MODELS, MODES } from "./demo.ts";
import { subscribeReply, type Scene } from "./scene.ts";

type Req = { type: string; [k: string]: unknown };

export const SETTINGS: SettingsResult = {
  daemon: { host: "demo", keepAwake: { supported: true } },
  settings: { orchestration: { enabled: false, workerCap: 4, workerMode: "default" as never, workerNotifications: true, closeFinished: true }, sessions: { defaultMode: "auto", engine: "claude", coldCacheCompact: "always" }, opencode: { path: "", autoModel: "", autoAllow: [], autoBlock: [], autoEnvironment: [], autoReplaceDefaults: false, autoSkipPermissions: [], autoOnlyPermissions: [], autoUnsure: "ask", autoModeLog: true, autoModeLogMaxMB: 20 }, codex: { path: "", enabled: false }, usageLimit: { autoContinue: false }, focus: { nextForYou: false }, notifications: { desktop: false }, power: { keepAwake: false }, performance: { monitor: false }, chrome: { enabled: false }, chat: { visualize: true }, terminalAccess: { enabled: true }, inlineTask: { enabled: true, model: "haiku", openCodeModel: "", codexModel: "" }, fork: { enabled: true }, claude: { account: "" }, history: { enabled: true, exclude: ["**/node_modules/**", "**/.git/**"] }, jira: { url: "", email: "", template: "{type}/{key}-{summary}", jql: "" }, git: { autoRepositoryDetection: true, repositoryScanIgnoredFolders: ["node_modules"], scanRepositories: [], ignoredRepositories: [], detectSubmodules: true, ignoreSubmodules: false, commitMessageInstruction: "", commitMessageInstructions: {}, commitMessageWarm: false, commitMessageEngine: "claude", commitMessageModel: "haiku", commitMessageOpenCodeModel: "", commitMessageCodexModel: "" }, launcher: { port: 4280, roots: [], tailscale: false, lan: false, allowBypass: false, updateCheck: true, osNotify: true, open: true }, labels: { projects: {}, sides: {} }, projects: { overrides: {} }, editor: { command: "", name: "" }, back: { marks: {} }, discussion: { byOwner: {} }, app: { icon: "", name: "" }, workspaces: { list: [] } },
};

export function daemonFor(scene: Scene): FakeDaemon {
  const byId = new Map(scene.sessions.map((s) => [s.info.id, s]));
  const terminals = scene.terminals ?? {};
  const list: ListResult = {
    sessions: scene.sessions.map((s) => s.info),
    assistant: { cwd: ASSISTANT },
    projects: scene.projects,
    recentProjects: [],
    permissionModes: [...MODES],
    ...(scene.worktrees && { worktrees: scene.worktrees }),
  };
  const defaults: FakeDaemon["replies"] = {
    "session.list": list,
    "session.subscribe": (req: Req) => {
      const s = byId.get(String(req.sessionId));
      if (!s) throw Object.assign(new Error("unknown session"), { code: "unknown_session" });
      return subscribeReply(s);
    },
    "models.list": { models: MODELS } satisfies ModelsResult,
    "settings.get": SETTINGS,
    "addons.list": { addons: [], picks: {} } satisfies AddonsListResult,
    "git.repos": (req: Req) => ({ repos: [{ path: String(req.cwd), rel: "", kind: "main", branch: "feature/checkout" }] }) satisfies GitReposResult,
    "session.defaultMode": { mode: "default" },
    "session.commands": { commands: [] },
    "git.status": { status: { branch: "feature/checkout", added: 12, removed: 3 } },
    "terminal.list": { terminals: Object.entries(terminals).map(([id, t]) => ({ id, title: t.title })) },
    "terminal.attach": (req: Req) => ({ buffer: terminals[String(req.terminalId)]?.output ?? "" }),
    "git.diff": { diff: { prefix: "", base: "9f2c1ab", files: [{ status: "M", path: "src/checkout/cart.ts", added: 9, removed: 2 }, { status: "A", path: "src/checkout/coupons.ts", added: 24, removed: 0, untracked: true }, { status: "M", path: "src/checkout/cart.test.ts", added: 6, removed: 0 }] } } satisfies GitDiffResult,
    "fs.list": (req: Req) => listDir(String(req.path)),
    "fs.read": (req: Req) => fileAfter(String(req.path)),
    "git.fileAt": (req: Req) => fileBefore(String(req.path)),
    "fs.watch": {},
    "fs.unwatch": {},
    "terminal.detach": {},
    "terminal.resize": {},
    "push.focus": {},
    "session.edits": { parts: [] } satisfies EditsResult,
    "session.artifacts": { parts: [] } satisfies ArtifactsResult,
    "fs.search": { paths: [] } satisfies FsSearchResult,
  };
  return { replies: { ...defaults, ...scene.replies }, events: scene.events, status: scene.connection };
}
