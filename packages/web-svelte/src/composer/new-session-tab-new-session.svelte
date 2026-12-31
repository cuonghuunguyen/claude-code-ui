<script lang="ts">
  // New-session tab (OpenCode empty state): prompt box, model, and the project chip; the first prompt creates the session.
  import type { InstallVoice } from "@web/voice.ts";
  import { untrack } from "svelte";
  import type { Worktree, ModelInfo, PermissionMode, Engine, EngineCapabilities, SlashCommand, AgentsResult, AgentInfo } from "@claude-ui/protocol";
  import { DEFAULT_ENGINE } from "@claude-ui/protocol";
  import type { DialogName } from "@web/commands.ts";
  import { slashRows } from "./slash-rows.ts";
  import { thinkingShown } from "@/lib/runes/thinking.svelte";
  import { timestampsShown } from "@/lib/runes/timestamps.svelte";
  import type { RequestError } from "@web/client.ts";
  import { NEW_TAB_DRAFT } from "@web/drafts.ts";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import { agentOfDraft, draftEngine, isEngineStartError } from "@web/new-session.ts";
  import { byRow, projectOf, worktreeName } from "@web/sessions.ts";
  import { projectName } from "@web/tabs.ts";
  import { GHOST, ROW } from "@web/toolbar-logic.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { Button } from "@/components/ui/button";
  import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger } from "@/components/ui/select";
  import SideBadge from "@/components/app/sides.svelte";
  import ProjectAvatar from "../chrome/tabs-bar-project-avatar.svelte";
  import FolderPlusIcon from "@lucide/svelte/icons/folder-plus";
  import GitBranchIcon from "@lucide/svelte/icons/git-branch";
  import GitBranchPlusIcon from "@lucide/svelte/icons/git-branch-plus";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import MonitorIcon from "@lucide/svelte/icons/monitor";
  import { assistantCwd } from "@/lib/runes/assistant-cwd.svelte";
  import ProjectPicker from "./project-picker.svelte";
  import PromptBox from "./prompt-box.svelte";
  import EngineIcon from "./new-session-tab-engine-icon.svelte";
  import type { StartOptions, FirstMessage } from "./new-session-tab.types.ts";
  import type { ModelFooterProps } from "./toolbar.types.ts";

  interface Props {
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
    /** The inline engine error's button. */
    onOpenEngineSettings?: (engine: Engine) => void;
    /** The engines the chooser offers. */
    engines?: readonly Engine[];
    /** The model picker's footer (OpenCode): link to its providers, and a failed list with Retry. */
    modelFooter?: ModelFooterProps;
    onOpenProject: () => void;
    onNewProject: () => void;
    onCloneRepo: () => void;
    onOpenPath?: () => void;
    onUpload: (file: File) => Promise<string>;
    onVoice?: InstallVoice;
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

  let { projects, worktrees = {}, cwd, onCwd, onNewWorktree, worktreeJob, models, draft, onDraft, modes, caps, onOpenEngineSettings, engines = [DEFAULT_ENGINE], modelFooter, onOpenProject, onNewProject, onCloneRepo, onOpenPath, onUpload, onVoice, onSearch, onCommands, onAgents, commandsRev, onStart, onDialog, inputRef = $bindable(null), connected = true, insert, onInserted }: Props = $props();

  type ShownError = Error & { shown?: boolean };
  const engine = $derived(draftEngine(draft));
  const folder = assistantCwd();
  const assistant = $derived(!!cwd && folder.current === cwd);
  // A failed start of an engine shows under the chips with the way to fix it.
  // `engine`: the Engine of the failed start (the draft may be switched meanwhile); the settings button opens its group.
  let engineError = $state<{ message: string; engine: Engine }>();
  const start = (c: string, first: FirstMessage) => {
    engineError = undefined;
    const { model, mode, effort } = draft;
    const failedEngine = engine;
    return onStart(c, { model, mode, effort, engine: draft.engine, ...(agent && { agent }) }, first).catch((e: RequestError) => {
      // Shown under the chips with the settings button: the prompt box keeps the draft and adds no "Prompt not sent" line.
      if (isEngineStartError(e.code)) {
        engineError = { message: e.message, engine: failedEngine };
        (e as ShownError).shown = true;
      }
      throw e;
    });
  };
  const project = $derived(cwd ? projectOf(cwd, worktrees) : "");
  const runIn = $derived(((project && worktrees[project]) || []).filter((w) => !w.outsideRoots).sort(byRow));
  const here = $derived(runIn.find((w) => w.path === cwd));
  const NEW_WT = "\0worktree";
  const creating = $derived(worktreeJob && !worktreeJob.error);
  // The agents of the folder (OpenCode), asked when the tab shows an Engine with agents; the draft starts as build (else the first).
  let agentList = $state<AgentInfo[]>([]);
  let subagentList = $state<AgentInfo[]>([]);
  let agentsFailed = $state(false);
  let agentsTry = $state(0);
  $effect(() => {
    const c = cwd;
    const eng = engine;
    void agentsTry;
    agentsFailed = false;
    if (!c || !connected || !caps?.agents) return void ((agentList = []), (subagentList = []));
    let stale = false;
    untrack(() => onAgents?.(c, eng))?.then(
      (r) => !stale && ((agentList = r.agents), (subagentList = r.subagents ?? [])),
      () => !stale && ((agentList = []), (subagentList = []), (agentsFailed = true)),
    );
    return () => void (stale = true);
  });
  // Until the list arrives (or when it failed) the chooser shows the pick, else the first agent of the list (OpenCode's default agent), else build.
  const agent = $derived(agentOfDraft(caps, draft.agent, agentList));
  // The project's commands, asked when the tab shows or the project changes; until they arrive only the dialog commands are listed.
  let commands = $state<SlashCommand[]>([]);
  $effect(() => {
    const c = cwd;
    const eng = engine;
    void commandsRev;
    if (!c || !connected) return void (commands = []);
    let stale = false;
    untrack(() => onCommands(c, eng)).then(
      (list) => !stale && (commands = list),
      () => {},
    );
    return () => void (stale = true);
  });
  $effect(() => {
    void cwd;
    void engine;
    commands = [];
  });
  // App commands without a session; a daemon before them has no such rows here.
  const extraCommands = $derived(cwd && onDialog && caps ? slashRows({ caps, models, model: draft.model, modes, prompts: 0, thinking: thinkingShown.current, timestamps: timestampsShown.current }) : []);
</script>

<div class="flex w-full max-w-[720px] flex-col items-center gap-4">
  <div class="w-full">
    <PromptBox
      draftKey={NEW_TAB_DRAFT}
      {cwd}
      {commands}
      onDialog={cwd ? onDialog : undefined}
      {extraCommands}
      {models}
      {modelFooter}
      model={draft.model}
      onModel={(m) => onDraft({ ...draft, model: m })}
      effort={draft.effort}
      onEffort={(e) => onDraft({ ...draft, effort: e })}
      {caps}
      mode={draft.mode}
      {modes}
      onMode={(m) => onDraft({ ...draft, mode: m })}
      {agent}
      {agentList}
      subagents={subagentList}
      onAgent={(a) => onDraft({ ...draft, agent: a })}
      {agentsFailed}
      onRetryAgents={() => agentsTry++}
      {onUpload}
      {onVoice}
      onSearch={cwd ? onSearch(cwd) : async () => []}
      onPrompt={(text, images) => (cwd ? start(cwd, { text, images }) : Promise.reject(new Error("no project")))}
      onBash={cwd && caps?.shell !== false ? (command) => start(cwd, { command }) : undefined}
      state={connected ? "idle" : "disconnected"}
      blocked={creating ? t("app.main.creatingWorktree") : undefined}
      blockedIcon={creating ? spinner : undefined}
      label={t("app.main.firstPrompt")}
      placeholder={cwd ? t("app.main.askClaudeIn", { engine: ENGINE_NAME[engine], place: worktreeName(cwd, worktrees) ?? projectName(cwd) }) : t("app.main.openProjectToStart")}
      autoFocus
      disabled={!cwd}
      bind:inputRef
      {insert}
      {onInserted}
    />
  </div>
  {#if cwd}
    <!-- Project chip: searchable Combobox (ProjectPicker); "Open project…" is pinned below the list. -->
    <div class="flex min-w-0 max-w-full flex-wrap items-center justify-center gap-1">
      <Select value={engine} onValueChange={(v) => v && onDraft({ ...draft, engine: v as Engine })}>
        <SelectTrigger aria-label={t("app.main.engineNamed", { name: ENGINE_NAME[engine] })} data-testid="engine-chip" class="{GHOST} max-md:h-11! text-foreground hover:bg-secondary">
          <span class="text-muted-foreground">{t("app.main.engine")}</span>
          <EngineIcon {engine} />
          <span class="font-medium">{ENGINE_NAME[engine]}</span>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} side="bottom" align="start" class="w-auto min-w-40 p-0.5">
          {#each engines as e (e)}
            <SelectItem value={e} class={ROW} data-testid="engine-{e}">
              <EngineIcon engine={e} />
              {ENGINE_NAME[e]}
            </SelectItem>
          {/each}
        </SelectContent>
      </Select>
      <ProjectPicker {projects} value={project} onChange={onCwd} {onOpenProject} {onNewProject} {onCloneRepo} {trigger} />
      {#if runIn.length > 1 || (onNewWorktree && runIn.length > 0)}
        <span class="inline-flex min-w-0 max-w-full items-center gap-1">
          <span aria-hidden="true" class="select-none text-faint">/</span>
          <!-- OpenCode PromptWorkspaceSelector: "Run session in", Run session in, Primary worktree (OpenCode: Local repository), the worktrees, New worktree. -->
          <Select value={cwd} onValueChange={(v) => (v === NEW_WT ? onNewWorktree?.(project) : v && onCwd(v))}>
            <SelectTrigger aria-label={t("app.main.runSessionInLabel", { name: here?.main ? t("app.main.primaryWorktree") : (here?.branch ?? projectName(cwd)) })} title={cwd} data-testid="worktree-chip" class="{GHOST} min-w-0 max-w-full max-md:h-11! text-foreground hover:bg-secondary">
              {#if here?.main}<MonitorIcon />{:else}<GitBranchIcon />{/if}
              <span class="min-w-0 max-w-50 truncate">{here?.main ? t("app.main.primaryWorktree") : (here?.branch ?? projectName(cwd))}</span>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false} side="bottom" align="start" class="w-auto min-w-48 max-w-[calc(100vw-2rem)] p-0.5">
              <SelectGroup>
                <SelectLabel>{t("app.main.runSessionIn")}</SelectLabel>
                {#each runIn as w (w.path)}
                  <SelectItem value={w.path} title={w.path} class={ROW}>
                    {#if w.main}<MonitorIcon />{:else}<GitBranchIcon />{/if}
                    <span class="truncate">{w.main ? t("app.main.primaryWorktree") : (w.branch ?? projectName(w.path))}</span>
                  </SelectItem>
                {/each}
              </SelectGroup>
              {#if onNewWorktree}
                <SelectSeparator />
                <SelectItem value={NEW_WT} class={ROW} data-testid="new-worktree-item">
                  <GitBranchPlusIcon />
                  <span class="truncate">{t("app.main.newWorktree")}</span>
                </SelectItem>
              {/if}
            </SelectContent>
          </Select>
        </span>
      {/if}
      {#if worktreeJob?.error}
        <p role="alert" class="w-full text-center text-destructive text-sm" data-testid="worktree-error">
          {t("app.main.worktreeNotCreated", { message: worktreeJob.error })}
        </p>
      {/if}
      {#if assistant && engine === "opencode"}
        <p class="w-full text-center text-muted-foreground text-xs" data-testid="assistant-opencode-note">{t("assistant.openCodeNote")}</p>
      {/if}
      {#if engineError}
        <div role="alert" class="flex w-full flex-col items-center gap-1 text-center text-destructive text-sm" data-testid="engine-error">
          <p>{engineError.message}</p>
          {#if onOpenEngineSettings}
            <Button variant="secondary" size="sm" onclick={() => onOpenEngineSettings(engineError!.engine)} class="max-md:h-11" data-testid="engine-error-settings">
              {t("app.main.openEngineSettings", { engine: ENGINE_NAME[engineError!.engine] })}
            </Button>
          {/if}
        </div>
      {/if}
    </div>
  {:else}
    <Button variant="secondary" size="sm" onclick={onOpenProject} data-testid="new-open-project" class="max-md:h-11">
      <FolderPlusIcon />
      {t("app.main.openProject")}
    </Button>
  {/if}
  {#if onOpenPath}
    <Button variant="ghost" size="sm" onclick={onOpenPath} data-testid="new-open-path" class="max-md:h-11">
      {t("app.main.openPath")}
    </Button>
  {/if}
</div>

{#snippet spinner()}
  <LoaderCircleIcon aria-hidden="true" class="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" />
{/snippet}
{#snippet trigger()}
  <ProjectAvatar cwd={project} />
  <span class="min-w-0 truncate font-medium" data-testid="new-project">{projectName(project)}</span>
  <SideBadge cwd={project} />
{/snippet}
