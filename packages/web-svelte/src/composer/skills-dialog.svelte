<script lang="ts">
  import { focusOnMount } from "@/lib/focus-on-mount";
  // "Slash commands" dialog (/skills), behaves like the Claude Code VS Code extension's: every command, and for skills their source,
  // token cost and state button. Logic and texts in skills.ts.
  import { untrack } from "svelte";
  import SearchIcon from "@lucide/svelte/icons/search";
  import type { ConfigCapabilities, Engine, SkillRow, SkillsResult, SkillsSetStateResult, SlashCommand } from "@claude-ui/protocol";
  import type { Request, RequestError } from "@web/client.ts";
  import { choose } from "@web/commands.ts";
  import { buildRows, nextState, noticeSlow, noticeUnconfirmed } from "@web/skills.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import SkillRowView from "./skills-dialog-skill-row-view.svelte";

  /**
   * `commands`: the shown session's commands (none on the new-session tab: every skill is then an inert row). `onRun`: what
   * clicking a command does, as `choose()` decides (send it, or put `/name ` in the prompt box). `changed`: bumped on `config.changed` for `cwd`.
   * `engine`, `config`: the shown Engine and its config flags (absent = Claude): the states the button cycles, and what the Engine lacks, with the reason.
   */
  type Props = {
    open: boolean;
    cwd: string;
    sessionId?: string;
    commands: SlashCommand[];
    changed?: number;
    engine?: Engine;
    config?: ConfigCapabilities;
    request: <T>(msg: Request) => Promise<T>;
    onRun: (r: ReturnType<typeof choose>) => void;
    onClose: () => void;
  };
  let { open, cwd, sessionId, commands, changed = 0, engine, config, request, onRun, onClose }: Props = $props();

  let skills = $state.raw<SkillRow[]>([]);
  let loading = $state(true);
  let loadError = $state<string>();
  let saving = $state<string>();
  let error = $state<string>();
  let notice = $state<string>();
  let filter = $state("");

  const base = $derived({ cwd, ...(sessionId && { sessionId }), ...(engine && { engine }) });
  // A slower older answer must not replace a newer one.
  let sent = 0;
  let shown = 0;
  async function load() {
    const n = ++sent;
    try {
      const r = await request<SkillsResult>({ type: "skills.list", ...base });
      if (n < shown) return;
      shown = n;
      loadError = undefined;
      skills = r.skills;
    } catch (e) {
      if (n < shown) return;
      shown = n;
      loadError = (e as Error).message || t("session.skillsDialog.loadFailedShort");
    } finally {
      if (n === shown) loading = false;
    }
  }

  $effect(() => {
    if (!open) return;
    void [cwd, sessionId, engine];
    untrack(() => {
      skills = [];
      loading = true;
      saving = undefined;
      error = undefined;
      notice = undefined;
      filter = "";
      void load();
    });
  });
  // The folder was reloaded (config.changed): the saved-for-later text no longer holds.
  $effect(() => {
    const c = changed;
    untrack(() => {
      if (!open || !c) return;
      if (notice === t("session.skillsDialog.savedLater")) notice = undefined;
      void load();
    });
  });

  /** Cycles a skill's state: the row shows the next one at once, then the daemon's answer (the session's own view of it). */
  async function change(skill: SkillRow) {
    if (saving) return;
    const state = nextState(skill.state, config?.skillStates);
    error = undefined;
    notice = undefined;
    saving = skill.name;
    skills = skills.map((s) => (s.name === skill.name ? { ...s, state } : s));
    try {
      const r = await request<SkillsSetStateResult>({ type: "skills.setState", ...base, name: skill.name, state, ...(skill.handles && { handles: skill.handles }) });
      skills = r.skills;
      if (!r.confirmed) notice = config ? t("session.skillsDialog.savedLater") : noticeUnconfirmed();
    } catch (e) {
      if ((e as RequestError).code === "cli_timeout") notice = noticeSlow();
      else error = (e as Error).message || t("session.skillsDialog.changeFailed");
      // Back to what the session shows.
      await load();
    } finally {
      saving = undefined;
    }
  }

  const rows = $derived(buildRows(commands, skills, filter));
  const none = $derived(!commands.length && !skills.length);
</script>

<ConfigDialog title={t("session.skillsDialog.title")} {open} {onClose} testId="skills-dialog">
  <label class="relative flex items-center">
    <SearchIcon class="pointer-events-none absolute left-3 size-4 text-faint" aria-hidden="true" />
    <input
      {@attach focusOnMount}
      type="text"
      bind:value={filter}
      placeholder={t("session.skillsDialog.filter")}
      aria-label={t("session.skillsDialog.filter")}
      autocomplete="off"
      spellcheck={false}
      class="h-9 w-full rounded-md bg-secondary/60 pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary max-md:h-11 max-md:text-base"
      data-testid="skills-filter"
    />
  </label>
  {#if loadError}<Banner kind="error">{t("session.skillsDialog.loadFailed", { error: loadError })}</Banner>{/if}
  {#if error}<Banner kind="error">{error}</Banner>{/if}
  {#if notice}<Banner kind="warning">{notice}</Banner>{/if}
  {#if config?.gaps.skillTokens}<p class="text-muted-foreground text-sm" data-testid="skills-tokens-gap">{config.gaps.skillTokens}</p>{/if}
  {#if loading && commands.length}<p class="text-muted-foreground text-sm">{t("session.skillsDialog.loadingSkills")}</p>{/if}
  {#if loading && !commands.length}<p class="text-muted-foreground text-sm">{t("session.skillsDialog.loadingCommands")}</p>{/if}
  {#if !loading && !rows.length}
    <p class="py-6 text-center text-muted-foreground text-sm">{none || !filter.trim() ? t("session.skillsDialog.none") : t("session.skillsDialog.noMatch")}</p>
  {/if}
  <div class="flex flex-col gap-px" data-testid="skills-list">
    {#each rows as r (r.id)}
      <SkillRowView row={r} {saving} engineStates={!!config} onRun={(c) => (onRun(choose(c)), onClose())} onChange={change} />
    {/each}
  </div>
</ConfigDialog>
