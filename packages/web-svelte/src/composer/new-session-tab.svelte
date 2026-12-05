<script lang="ts">
  import type { Worktree, ModelInfo, PermissionMode, Engine, EngineCapabilities, SlashCommand, AgentsResult } from "@claude-ui/protocol";
  import type { DialogName } from "@web/commands.ts";
  import type { StartOptions, FirstMessage } from "./new-session-tab.types.ts";
  import type { ModelFooterProps } from "./toolbar.types.ts";

  interface Props { active: boolean; 
    projects: string[];
    /** session.list worktrees: the chosen project's ones fill the Run session in chip. */
    worktrees?: Record<string, Worktree[]>;
    cwd?: string;
    onCwd: (cwd: string) => void;
    /** Run session in → New worktree: creates one in this project's repository. */
    onNewWorktree?: (project: string) => void;
    /** Worktree being created for this project: the prompt is held; `error`: shown under the chips. */
    worktreeJob?: { error?: string };
    models: ModelInfo[];
    draft: StartOptions;
    onDraft: (d: StartOptions) => void;
    modes: PermissionMode[];
    /** Flags of the draft's Engine; none = all. */
    caps?: EngineCapabilities;
    /** The inline OpenCode error's button. */
    onOpenOpenCodeSettings?: (engine: Engine) => void;
    /** The model picker's footer (OpenCode): link to its providers, and a failed list with Retry. */
    modelFooter?: ModelFooterProps;
    onOpenProject: () => void;
    onNewProject: () => void;
    onCloneRepo: () => void;
    onOpenPath?: () => void;
    onUpload: (file: File) => Promise<string>;
    onSearch: (cwd: string) => (query: string) => Promise<string[]>;
    /** Commands and skills of a project for the `/` menu (no session exists yet). */
    onCommands: (cwd: string, engine: Engine) => Promise<SlashCommand[]>;
    /** The primary agents of a project's folder (Engines with `agents`) for the agent chooser. */
    onAgents?: (cwd: string, engine: Engine) => Promise<AgentsResult>;
    /** Changes on any config.changed (a user-wide change shows in every project): the commands are asked again. */
    commandsRev?: number;
    /** Rejects when the session was not created; the prompt box keeps the draft. */
    onStart: (cwd: string, opts: StartOptions, first: FirstMessage) => Promise<void>;
    /** `/mcp`, `/skills`, `/plugins` typed alone, `/resume` with or without text: opens that dialog of `cwd` instead of creating a session. */
    onDialog?: (dialog: DialogName, arg?: string) => void;
    inputRef?: HTMLTextAreaElement | null /* bindable: ref -> $bindable element */;
    connected?: boolean;
    /** Text the panels send to the prompt (a file mention, a quote): GH-430, the panels show on this tab too. */
    insert?: string;
    onInserted?: () => void;
  }

  let { active, projects, worktrees, cwd, onCwd, onNewWorktree, worktreeJob, models, draft, onDraft, modes, caps, onOpenOpenCodeSettings, modelFooter, onOpenProject, onNewProject, onCloneRepo, onOpenPath, onUpload, onSearch, onCommands, onAgents, commandsRev, onStart, onDialog, inputRef = $bindable(), connected, insert, onInserted }: Props = $props();
  void [active, projects, worktrees, cwd, onCwd, onNewWorktree, worktreeJob, models, draft, onDraft, modes, caps, onOpenOpenCodeSettings, modelFooter, onOpenProject, onNewProject, onCloneRepo, onOpenPath, onUpload, onSearch, onCommands, onAgents, commandsRev, onStart, onDialog, inputRef, connected, insert, onInserted];
</script>

<div data-stub="new-session-tab"></div>
