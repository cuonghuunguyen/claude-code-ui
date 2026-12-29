// Every scene by name: the key is the PNG name. Add a scene file here to make `npm run docs:shots` capture it.
import type { Scene } from "./scene.ts";
import { scene as focus } from "./scenes/focus.ts";
import { scene as newSession } from "./scenes/new-session.ts";
import { scene as files } from "./scenes/files.ts";
import { scene as groupMenu } from "./scenes/group-menu.ts";
import { scene as sessionsScene } from "./scenes/sessions.ts";
import { scene as terminal } from "./scenes/terminal.ts";
import { scene as permissions } from "./scenes/permissions.ts";
import { scene as settings } from "./scenes/settings.ts";
import { scene as git } from "./scenes/git.ts";
import { scene as opencode } from "./scenes/opencode.ts";
import { scene as codex } from "./scenes/codex.ts";
import { scene as discussion } from "./scenes/discussion.ts";
import { scene as changes } from "./scenes/changes.ts";
import { scene as cleanUp } from "./scenes/clean-up.ts";
import { scene as contextMenu } from "./scenes/context-menu.ts";
import { scene as gitGraph } from "./scenes/git-graph.ts";
import { scene as keepAwake } from "./scenes/keep-awake.ts";
import { scene as openProject } from "./scenes/open-project.ts";
import { scene as palette } from "./scenes/palette.ts";
import { scene as panes } from "./scenes/panes.ts";
import { scene as phone } from "./scenes/phone.ts";
import { scene as sessionScene } from "./scenes/session.ts";
import { scene as shortcuts } from "./scenes/shortcuts.ts";
import { scene as splitView } from "./scenes/split-view.ts";
import { scene as scheduled } from "./scenes/scheduled.ts";
import { scene as workspaces } from "./scenes/workspaces.ts";
import { scene as assistant } from "./scenes/assistant.ts";
import { scene as workspace } from "./scenes/workspace.ts";

export const SCENES: Record<string, Scene> = { permissions, focus, "new-session": newSession, files, terminal, sessions: sessionsScene, "group-menu": groupMenu, settings, git, opencode, codex, discussion, changes, "clean-up": cleanUp, "context-menu": contextMenu, "git-graph": gitGraph, "keep-awake": keepAwake, "open-project": openProject, palette, panes, phone, session: sessionScene, shortcuts, "split-view": splitView, scheduled, workspaces, assistant, workspace };

export { TIKTOK } from "./tiktok.ts";
