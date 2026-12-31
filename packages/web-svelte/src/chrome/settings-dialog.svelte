<script lang="ts" module>
  export { saveGroup } from "@web/settings-group.ts";
</script>

<script lang="ts">
  // Settings dialog (docs/spec.md "Settings"): two panes on the ConfigDialog shell, a list of groups under category headings on the left
  // and the sections of the selected group on the right (below md: the list first, a group drills in with a Back button). App-wide,
  // daemon-side settings come from SECTIONS (a section may hold rows of several settings sections); per-browser choices (General, Layout)
  // never reach the daemon. Eleven groups under four headings; rarely changed rows sit in a collapsed Advanced block.
  // A later setting is one more row in SECTIONS or a section component; a later section joins a group in `groups`.
  import { untrack } from "svelte";
  import { DEFAULT_COMMIT_INSTRUCTION, LOCAL_SIDE, type ClaudeAccountInfo, type CodexAccountResult, type DockerState, type Engine, type ListResult, type Settings, type SettingsPatch, type SettingsResult, type SideInfo, type UpdateCheckResult } from "@claude-ui/protocol";
  import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
  import FolderCogIcon from "@lucide/svelte/icons/folder-cog";
  import type { Request } from "@web/client.ts";
  import { engineName } from "@web/engine-name.ts";
  import { isImeKey } from "@web/ime.ts";
  import type { Key } from "@web/i18n.ts";
  import { onDaemonMachine } from "@web/open-external-menu.ts";
  import { overridesOf } from "@web/project-settings.ts";
  import { loadGroup, storeGroup, takeLandOnGroup } from "@web/settings-group.ts";
  import type { AutoClose } from "@web/tab-cleanup.ts";
  import type { TabGrouping } from "@web/tab-grouping.ts";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import Switch from "@/components/app/switch.svelte";
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
  import { t } from "@/lib/runes/i18n.svelte";
  import AboutSection from "./about-settings.svelte";
  import BrowserLogsSection from "./browser-logs-settings.svelte";
  import ClaudeAccountSection from "./claude-account-settings.svelte";
  import ClaudeConfigSection from "./claude-config-section.svelte";
  import GuideSection from "./guide-settings.svelte";
  import InstructionSetting from "./instruction-setting.svelte";
  import JiraSection from "./jira-settings.svelte";
  import ListSetting from "./list-setting.svelte";
  import OpenAppSection from "./open-app-settings.svelte";
  import OpenCodeSection from "./opencode-settings.svelte";
  import CodexSection from "./codex-settings.svelte";
  import PerformanceSection from "./perf-settings.svelte";
  import AdvancedBlock from "./settings-advanced.svelte";
  import AddonsSection from "./settings-dialog-addons-section.svelte";
  import AppearanceSection from "./settings-dialog-appearance-section.svelte";
  import ChangesSection from "./settings-dialog-changes-section.svelte";
  import KeyboardSection from "./settings-dialog-keyboard-section.svelte";
  import LauncherShortcutRow from "./settings-dialog-launcher-shortcut-row.svelte";
  import NotificationsSection from "./settings-dialog-notifications-section.svelte";
  import OverriddenMarker from "./settings-dialog-overridden-marker.svelte";
  import RecommendationsSection from "./settings-dialog-recommendations-section.svelte";
  import ScreenSection from "./settings-dialog-screen-section.svelte";
  import SendingSection from "./settings-dialog-sending-section.svelte";
  import VoiceSection from "./settings-dialog-voice-section.svelte";
  import SidebarSection from "./settings-dialog-sidebar-section.svelte";
  import SidesSection from "./settings-dialog-sides-section.svelte";
  import TabsSection from "./settings-dialog-tabs-section.svelte";
  import TimelineSection from "./settings-dialog-timeline-section.svelte";
  import UsageRingRow from "./settings-dialog-usage-ring-row.svelte";
  import { overriddenRows, SECTIONS, type Daemon, type DaemonSection, type Group, type PushUi, type Row } from "./settings-dialog.ts";
  import type { UpdateInfo } from "./update.types.ts";

  type Props = {
    open: boolean;
    /** Bumped when another client changed the settings (reloads them). */
    changed?: number;
    request: <T>(msg: Request) => Promise<T>;
    onClose: () => void;
    tabGrouping?: TabGrouping;
    onTabGrouping?: (g: TabGrouping) => void;
    tabCompact?: boolean;
    onTabCompact?: (on: boolean) => void;
    tabAutoClose?: AutoClose;
    onTabAutoClose?: (v: AutoClose) => void;
    onShortcuts?: () => void;
    onAddons?: () => void;
    /** An Engine's login or logout happened: its model lists are stale. */
    onProvidersChanged?: (engine: Engine) => void;
    /** The last push about the login of Codex, per machine (Side id). */
    codexAccounts?: Record<string, CodexAccountResult>;
    /** The Engines of each Side. */
    sideEngines?: ListResult["sideEngines"];
    onRestartGuide?: () => void;
    /** Opens the Project settings dialog of `project` (the Settings dialog closes). */
    onProjectSettings?: () => void;
    /** Opens the Claude login terminal (none: no project is open). */
    onLogin?: () => void;
    push?: PushUi;
    sides?: SideInfo[];
    docker?: DockerState;
    update?: UpdateInfo;
    onCheckUpdate?: () => Promise<UpdateCheckResult>;
    /** The project shown: its own commit message instruction gets a row in Settings › Files & Git. */
    project?: { cwd: string; name: string; /** Side id of the Project; absent = `local`. */ side?: string };
    /** `/config`: on Engines, the section of this Engine is scrolled to and its heading focused. */
    initialEngine?: Engine;
  };
  let { open, changed = 0, request, onClose, tabGrouping, onTabGrouping, tabCompact = false, onTabCompact, tabAutoClose = "off", onTabAutoClose, onShortcuts, onAddons, onProvidersChanged, codexAccounts, sideEngines, onLogin, onRestartGuide, onProjectSettings, push, sides, docker: _docker, update, onCheckUpdate, project, initialEngine }: Props = $props();

  let settings = $state.raw<Settings>();
  let error = $state<string>();
  let daemon = $state.raw<Daemon>();
  let saving = $state(false);
  let claudeAccounts = $state.raw<ClaudeAccountInfo[]>([]);
  let jiraToken = $state(false);
  let jiraTokenReset = $state(false);
  // The number field's text while typing; committed on Enter or blur.
  let draft = $state<Record<string, string>>({});

  // What the shown Project overrides (a Worktree is passed as its Project; the Side keys the entry). None without a Project.
  const side = $derived(project?.side ?? LOCAL_SIDE);
  const overrides = $derived(project ? overridesOf(settings?.projects?.overrides, { [project.cwd]: side }, project.cwd) : {});
  const overriddenIn = $derived(overriddenRows(overrides));
  const openProject = $derived(project ? onProjectSettings : undefined);

  // The parent passes all properties as one object: a change of any of them runs an effect that reads one. These two only follow their own value.
  const isOpen = $derived(open);
  const changes = $derived(changed);
  $effect(() => {
    void changes;
    // A refetch (the own save's settings_changed included) keeps the drafts: a field still being edited is not overwritten.
    if (!isOpen) return void (draft = {});
    let live = true;
    untrack(() => request<SettingsResult>({ type: "settings.get" })).then(
      (r) => {
        if (!live) return;
        settings = r.settings;
        daemon = r.daemon;
        jiraToken = !!r.jiraToken;
        jiraTokenReset = !!r.jiraTokenReset;
        claudeAccounts = r.claudeAccounts ?? [];
        error = undefined;
      },
      (e: Error) => live && (error = e.message),
    );
    return () => void (live = false);
  });

  const save = async (patch: SettingsPatch, field?: string, rethrow = false, quiet = false) => {
    saving = true;
    try {
      const r = await request<SettingsResult>({ type: "settings.set", patch });
      settings = r.settings;
      daemon = r.daemon;
      jiraToken = !!r.jiraToken;
      jiraTokenReset = !!r.jiraTokenReset;
      claudeAccounts = r.claudeAccounts ?? [];
      error = undefined;
      if (field) draft = (({ [field]: _, ...rest }) => rest)(draft);
    } catch (e) {
      if (!quiet) error = (e as Error).message;
      if (rethrow) throw e;
    } finally {
      saving = false;
    }
  };

  let pick = $state(loadGroup());
  // Every way of opening Settings shows the stored group (one set while it was closed included).
  $effect(() => void (isOpen && (pick = loadGroup())));
  // Below md: false shows the list of groups, true the settings of the selected group.
  let drilled = $state(false);
  $effect(() => {
    if (!isOpen) return;
    drilled = takeLandOnGroup();
  });
  const tabRefs = new Map<string, HTMLButtonElement>();
  let panel = $state<HTMLDivElement>();
  const rk = (sec: string, key: string, part: "label" | "hint") => t(`settings.row.${sec}.${key}.${part}` as Key);
  /** The select option's text: its catalog key, or the value itself for a setting value of VS Code's Git extension (true, subFolders, openEditors). */
  const optionLabel = (o?: { value: string; label?: Key }) => o && (o.label ? t(o.label) : o.value);
  const codexOn = $derived(!!settings?.codex?.enabled || !!daemon?.codexForced);
  const known = (r: Row) => !!settings?.[r.sec] && (!["codexModel", "commitMessageCodexModel"].includes(r.key) || codexOn);
  /** Codex is a choice only while it is on. */
  const choices = (r: Extract<Row, { kind: "select" }>) => (r.key === "commitMessageEngine" && !codexOn ? r.options.filter((o) => o.value !== "codex") : r.options);
  const jiraOverridden = $derived((["url", "email", "template", "jql"] as const).filter((k) => overrides.jira?.[k]).map((k) => t(`jira.${k}` as Key)).join(", "));

  // One entry per group, in list order; `category` puts it under a heading. A group holds one or more sections.
  const groups = $derived<Group[]>([
    { id: "appearance", title: t("settings.group.appearance"), category: "App" },
    { id: "general", title: t("settings.group.general"), category: "App" },
    { id: "layout", title: t("settings.group.layout"), category: "App" },
    { id: "sessions", title: t("settings.group.sessions"), category: "Sessions" },
    { id: "orchestration", title: t("settings.section.orchestration"), category: "Sessions" },
    { id: "engines", title: t("settings.group.engines"), category: "Integrations" },
    // An older daemon has no `jira` settings: no group.
    ...(settings?.jira ? [{ id: "jira", title: "Jira", category: "Integrations" as const }] : []),
    { id: "files", title: t("settings.group.files"), category: "Integrations" },
    { id: "sides", title: t("settings.group.sides"), category: "System" },
    // An older daemon has no `launcher` settings: no group.
    ...(!settings || settings.launcher ? [{ id: "launcher", title: t("settings.section.launcher"), category: "System" as const }] : []),
    { id: "help", title: t("settings.group.help"), category: "System" },
  ]);
  const selected = $derived(groups.find((g) => g.id === pick) ?? groups[0]!);
  const engineShown = $derived(isOpen && !!settings && selected.id === "engines" ? initialEngine : undefined);
  $effect(() => {
    const engine = engineShown;
    if (!engine) return;
    // After the sections rendered and the dialog placed its own initial focus.
    const timer = setTimeout(() => {
      // Claude: the heading of its own settings (`/config`), not the account's.
      const section = panel?.querySelector(`[data-engine="${engine}"]`);
      const heading = section?.querySelector<HTMLElement>('[data-testid="settings-claudeConfig"] h3') ?? section?.querySelector<HTMLElement>("h3");
      if (!heading) return;
      heading.tabIndex = -1;
      heading.scrollIntoView?.({ block: "start" });
      heading.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  });
  const choose = (id: string, focus = false) => {
    pick = id;
    storeGroup(id);
    if (focus) tabRefs.get(id)?.focus();
  };
  const onListKey = (e: KeyboardEvent) => {
    const at = groups.findIndex((g) => g.id === selected.id);
    const to = e.key === "ArrowDown" ? (at + 1) % groups.length : e.key === "ArrowUp" ? (at - 1 + groups.length) % groups.length : e.key === "Home" ? 0 : e.key === "End" ? groups.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    choose(groups[to]!.id, true);
  };
  // Back from a drilled-in group: the focus returns to its entry in the list.
  let backEl = $state<HTMLButtonElement>();
  // Drilling in below md hides the list, so the tapped group loses its focus (it fell to the dialog): the Back button takes it.
  // On desktop the Back button is not shown, focus() does nothing and the group keeps the focus.
  const drillIn = (id: string) => {
    choose(id);
    drilled = true;
    setTimeout(() => backEl?.focus(), 0);
  };
  const back = () => {
    drilled = false;
    setTimeout(() => tabRefs.get(selected.id)?.focus(), 0);
  };
  const sidesList = $derived<SideInfo[]>(sides?.length ? sides : [{ id: LOCAL_SIDE, label: t("settings.sides.local"), state: "ready" }]);
</script>

{#snippet loading()}
  {#if !settings && !error}<p class="text-muted-foreground text-sm">{t("settings.loading")}</p>{/if}
{/snippet}

{#snippet row(r: Row)}
  {#if settings}
    {@const id = `settings-${r.sec}-${r.key}`}
    {@const label = rk(r.sec, r.key, "label")}
    <!-- The warm process is Claude only. -->
    {@const warmOff = r.sec === "git" && r.key === "commitMessageWarm" && (settings.git.commitMessageEngine ?? "claude") !== "claude"}
    {@const hint = warmOff ? t("settings.git.warmOther", { engine: engineName(settings.git.commitMessageEngine) }) : rk(r.sec, r.key, "hint")}
    {@const value = (settings[r.sec] as Record<string, unknown>)[r.key]}
    {@const patch = (v: unknown) => ({ [r.sec]: { [r.key]: v } }) as SettingsPatch}
    {@const marked = overriddenIn.has(`${r.sec}.${r.key}`)}
    {@const described = `${id}-hint${marked ? ` ${id}-overridden-text` : ""}`}
    {#if r.kind === "text"}
      <InstructionSetting {id} {label} {hint} value={value as string} placeholder={DEFAULT_COMMIT_INSTRUCTION} onSave={(next) => void save(patch(next))} />
    {:else if r.kind === "list"}
      <ListSetting {id} {label} {hint} value={value as string[]} {saving} onSave={(next) => save(patch(next), undefined, true)} />
    {:else}
      <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div class="min-w-0 flex-1">
          <label for={id} class="block text-sm">{label}</label>
          <span id="{id}-hint" class="block text-muted-foreground text-xs">{hint}</span>
          {#if r.sec === "git" && r.key === "commitMessageOpenCodeModel" && settings.git.commitMessageEngine === "opencode" && !settings.git.commitMessageOpenCodeModel}
            <span class="block text-warning text-xs" data-testid="settings-git-modelMissing">{t("settings.git.modelMissing")}</span>
          {/if}
          {#if r.key === "commitMessageEngine" && value === "codex" && !codexOn}
            <span class="block text-warning text-xs" data-testid="settings-git-codexOff">{t("settings.git.codexOff")}</span>
          {/if}
          {#if marked}<OverriddenMarker id="{id}-overridden" onOpen={openProject} />{/if}
        </div>
        {#if r.kind === "switch"}
          <Switch on={value === true} {label} held={saving || warmOff} onToggle={(on) => void save(patch(on))} title={label} describedBy={described} testId={id} />
        {:else if r.kind === "select"}
          <Select value={String(value)} items={choices(r).map((o) => ({ value: o.value, label: optionLabel(o) ?? o.value }))} onValueChange={(v) => v && void save(patch(r.parse ? r.parse(v) : v))}>
            <SelectTrigger {id} aria-describedby={described} aria-label={label} data-testid={id} class="w-44 max-md:data-[size=default]:h-11">
              <SelectValue>{#snippet children(v)}{optionLabel(r.options.find((o) => o.value === v)) ?? v}{/snippet}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {#each choices(r) as o (o.value)}
                <SelectItem value={o.value} label={optionLabel(o)} data-testid="{id}-{o.value}">
                  {optionLabel(o)}
                </SelectItem>
              {/each}
            </SelectContent>
          </Select>
        {:else if r.kind === "line"}
          <input
            {id}
            aria-describedby={described}
            type="text"
            spellcheck={false}
            autocapitalize="off"
            autocomplete="off"
            placeholder={r.placeholder}
            value={draft[id] ?? String(value)}
            oninput={(e) => (draft = { ...draft, [id]: e.currentTarget.value })}
            onblur={() => id in draft && void save(patch(draft[id]!.trim() || (r.key === "commitMessageModel" ? r.placeholder : "")), id)}
            onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && (e.preventDefault(), e.currentTarget.blur())}
            class="h-8 w-44 min-w-0 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:w-36"
            data-testid={id}
          />
        {:else if r.kind === "number"}
          <input
            {id}
            aria-describedby={described}
            type="number"
            inputmode="numeric"
            min={r.min}
            max={r.max}
            step={1}
            value={draft[id] ?? String(value)}
            oninput={(e) => (draft = { ...draft, [id]: e.currentTarget.value })}
            onblur={() => id in draft && void save(patch(draft[id] === "" ? NaN : Number(draft[id])), id)}
            onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && (e.preventDefault(), e.currentTarget.blur())}
            class="h-8 w-16 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
            data-testid={id}
          />
        {/if}
      </div>
    {/if}
  {/if}
{/snippet}

<!-- A row of a settings section the daemon does not know (an older daemon lacks `performance`) is left out; a section left with no row is left out. -->
{#snippet daemonSection(sec: DaemonSection, extra?: import("svelte").Snippet)}
  {#if settings}
    {@const rows = sec.rows.filter(known)}
    {@const advanced = (sec.advanced ?? []).filter(known)}
    {#if rows.length || advanced.length}
      <section aria-labelledby="settings-{sec.id}" class="flex flex-col" data-testid="settings-{sec.id}">
        <h3 id="settings-{sec.id}" class="pb-1 font-medium text-[13px] text-muted-foreground">
          {t(sec.title)}
        </h3>
        {#if sec.intro}
          <p class="pb-1 text-muted-foreground text-xs" data-testid="settings-{sec.id}-intro">
            {t(sec.intro)}
          </p>
        {/if}
        {#each rows as r (`${r.sec}.${r.key}`)}{@render row(r)}{/each}
        {@render extra?.()}
        <AdvancedBlock id={sec.id} count={advanced.length}>
          {#each advanced as r (`${r.sec}.${r.key}`)}{@render row(r)}{/each}
        </AdvancedBlock>
      </section>
    {/if}
  {/if}
{/snippet}

<!-- Built only with a `git` section: a daemon without it shows no Commit message section. -->
{#snippet projectInstruction()}
  {#if settings?.git && project}
    {@const git = settings.git}
    {@const cwd = project.cwd}
    <InstructionSetting
      id="settings-git-projectInstruction"
      label={t("settings.git.projectInstruction.label", { project: project.name })}
      hint={t("settings.git.projectInstruction.hint")}
      value={git.commitMessageInstructions[cwd] ?? ""}
      placeholder={git.commitMessageInstruction || DEFAULT_COMMIT_INSTRUCTION}
      onSave={(next) => {
        const { [cwd]: _, ...rest } = git.commitMessageInstructions;
        void save({ git: { commitMessageInstructions: next ? { ...rest, [cwd]: next } : rest } });
      }}
    />
  {/if}
{/snippet}

{#snippet usageExtra()}<UsageRingRow />{/snippet}
{#snippet performanceExtra()}<PerformanceSection {request} />{/snippet}
{#snippet launcherExtra()}
  {#if settings?.launcher}
    <p class="border-t pt-2 text-muted-foreground text-xs" data-testid="settings-launcher-url">
      {t("settings.launcher.url", { port: String(settings.launcher.port) })}
    </p>
  {/if}
{/snippet}

<ConfigDialog title={t("settings.title")} {open} {onClose} testId="settings-dialog">
  {#if error}<Banner kind="error">{error}</Banner>{/if}
  {#if project && onProjectSettings}
    <button type="button" onclick={onProjectSettings} class="flex h-7 items-center gap-1.5 self-start rounded-md px-1 text-sm underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="settings-project-settings">
      <FolderCogIcon class="size-4" aria-hidden="true" />
      {t("settings.projectSettings", { project: project.name })}
    </button>
  {/if}
  <div class="flex min-h-0 gap-4 md:h-[480px] max-md:flex-1" data-testid="settings-layout">
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div role="tablist" aria-label={t("settings.groups")} aria-orientation="vertical" onkeydown={onListKey} class="flex w-40 shrink-0 flex-col gap-0.5 overflow-y-auto max-md:w-full {drilled ? 'max-md:hidden' : ''}" data-testid="settings-groups">
      {#each groups as g, i (g.id)}
        <!-- A category heading is a visual divider only: the tablist holds tabs, and every tab name stands on its own. -->
        {#if g.category !== groups[i - 1]?.category}
          <div aria-hidden="true" class="px-3 pb-0.5 font-medium text-[11px] text-muted-foreground/70 uppercase tracking-wide max-md:pb-1 {i ? 'pt-2 max-md:pt-3' : ''}" data-testid="settings-category-{g.category.toLowerCase()}">
            {t(`settings.category.${g.category}`)}
          </div>
        {/if}
        <button
          {@attach (el) => {
            tabRefs.set(g.id, el);
            return () => void tabRefs.delete(g.id);
          }}
          type="button"
          role="tab"
          id="settings-tab-{g.id}"
          aria-selected={g.id === selected.id}
          aria-controls="settings-panel"
          tabindex={g.id === selected.id ? 0 : -1}
          onclick={() => drillIn(g.id)}
          class="flex h-7 shrink-0 items-center rounded-md px-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 {g.id === selected.id ? 'bg-accent text-foreground md:font-medium' : 'text-muted-foreground hover:bg-accent/60'}"
          data-testid="settings-group-{g.id}"
        >
          {g.title}
        </button>
      {/each}
    </div>
    <div bind:this={panel} role="tabpanel" id="settings-panel" aria-labelledby="settings-tab-{selected.id}" class="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto pr-3 pl-0.5 {drilled ? '' : 'max-md:hidden'}" data-testid="settings-panel">
      <button bind:this={backEl} type="button" onclick={back} class="flex h-11 items-center gap-1 self-start rounded-md pr-3 text-muted-foreground text-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:hidden" data-testid="settings-back">
        <ChevronLeftIcon class="size-4" />
        {t("settings.title")}
      </button>
      {#if selected.id === "appearance"}
        <AppearanceSection app={settings?.app} {request} />
      {:else if selected.id === "general"}
        <SendingSection />
        <VoiceSection {request} />
        <TimelineSection />
        <ScreenSection {settings} {daemon} {saving} {save} />
        <NotificationsSection {push} {settings} {daemon} {saving} {save} />
        {#if onShortcuts}<KeyboardSection {onShortcuts} />{/if}
        {#if onAddons}<AddonsSection {onAddons} />{/if}
        <RecommendationsSection />
      {:else if selected.id === "layout"}
        <SidebarSection />
        {#if onTabGrouping}<TabsSection grouping={tabGrouping ?? "project"} onGrouping={onTabGrouping} compact={tabCompact} onCompact={onTabCompact} autoClose={tabAutoClose} onAutoClose={onTabAutoClose} />{/if}
        <ChangesSection />
      {:else if selected.id === "sessions"}
        {@render loading()}
        {@render daemonSection(SECTIONS.sessions)}
        {@render daemonSection(SECTIONS.features)}
        {@render daemonSection(SECTIONS.usage, usageExtra)}
      {:else if selected.id === "orchestration"}
        {@render loading()}
        {@render daemonSection(SECTIONS.orchestration)}
      {:else if selected.id === "engines"}
        {#if settings}
          {#if project && overrides.account !== undefined && side === LOCAL_SIDE}<OverriddenMarker id="settings-account-overridden" onOpen={openProject} />{/if}
          <div data-engine="claude" class="contents">
            <ClaudeAccountSection active={settings.claude?.account ?? ""} accounts={claudeAccounts} envToken={!!daemon?.claudeEnvToken} {request} onResult={(r) => ((settings = r.settings), (claudeAccounts = r.claudeAccounts ?? []), (error = undefined))} onError={(m) => (error = m)} onLogin={onLogin ?? (() => {})} />
            <ClaudeConfigSection {request} cwd={project?.cwd} />
            {@render daemonSection(SECTIONS.chrome)}
          </div>
          <!-- An older daemon has no `opencode` settings: no section. -->
          {#if settings.opencode}<div data-engine="opencode" class="contents"><OpenCodeSection opencode={settings.opencode} {saving} {save} {request} onProviders={() => onProvidersChanged?.("opencode")} /></div>{/if}
          <!-- An older daemon has no Auto mode options: no block. -->
          {#if settings.opencode?.autoUnsure !== undefined}{@render daemonSection(SECTIONS.openCodeAutoMode)}{/if}
          <!-- An older daemon has no switch for Codex: no section. -->
          {#if settings.codex?.enabled !== undefined}<div data-engine="codex" class="contents"><CodexSection codex={settings.codex} forced={!!daemon?.codexForced} accounts={codexAccounts} {sides} {sideEngines} sidesKnown={!!daemon?.codexSides} {side} {saving} {save} {request} /></div>{/if}
        {:else}
          {@render loading()}
        {/if}
      {:else if selected.id === "jira" && settings?.jira}
        {#if jiraOverridden}<OverriddenMarker id="settings-jira-overridden" what={jiraOverridden} onOpen={openProject} />{/if}
        <JiraSection jira={settings.jira} tokenSet={jiraToken} tokenReset={jiraTokenReset} {saving} {save} {request} onResult={(r) => ((settings = r.settings), (jiraToken = !!r.jiraToken), (jiraTokenReset = !!r.jiraTokenReset), (error = undefined))} onError={(m) => (error = m)} />
      {:else if selected.id === "files"}
        {@render loading()}
        {@render daemonSection(SECTIONS.repositories)}
        {@render daemonSection(SECTIONS.commitMessage, projectInstruction)}
        {@render daemonSection(SECTIONS.history)}
        <!-- A daemon that lists editors (older ones and Sides have no `editor`); read-only for a browser not on the daemon machine. -->
        {#if settings?.editor && daemon?.editors}
          <OpenAppSection editor={settings.editor} readOnly={!onDaemonMachine()} {saving} {request} onResult={(r) => ((settings = r.settings), (daemon = r.daemon), (error = undefined))} onError={(m) => (error = m)} />
        {/if}
      {:else if selected.id === "sides"}
        <SidesSection sides={sidesList} {request} onError={(m) => (error = m)} />
      {:else if selected.id === "launcher"}
        {@render loading()}
        {#if daemon?.shortcut}
          <LauncherShortcutRow installed={daemon.shortcut.installed} {request} onInstalled={(installed) => daemon && (daemon = { ...daemon, shortcut: { installed } })} onError={(m) => (error = m || undefined)} />
        {/if}
        {@render daemonSection(SECTIONS.launcher, launcherExtra)}
      {:else if selected.id === "help"}
        {#if onRestartGuide}<GuideSection onRestart={onRestartGuide} />{/if}
        <AboutSection daemonVersion={daemon?.version} {update} {onCheckUpdate} {request} />
        {#if settings?.performance}{@render daemonSection(SECTIONS.performance, performanceExtra)}{/if}
        <BrowserLogsSection />
      {/if}
    </div>
  </div>
</ConfigDialog>
