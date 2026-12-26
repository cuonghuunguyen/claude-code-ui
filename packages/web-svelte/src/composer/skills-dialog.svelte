<script lang="ts">
  import { focusOnMount } from "@/lib/focus-on-mount";
  // "Slash commands" dialog (/skills), behaves like the Claude Code VS Code extension's: every command, and for skills their source,
  // token cost and state button. Logic and texts in skills.ts.
  import { untrack } from "svelte";
  import SearchIcon from "@lucide/svelte/icons/search";
  import type { ConfigCapabilities, Engine, SkillRow, SkillState, SkillsResult, SkillsSetStateResult, SlashCommand } from "@claude-ui/protocol";
  import type { Request, RequestError } from "@web/client.ts";
  import { choose } from "@web/commands.ts";
  import { buildRows, nextState, noticeSlow, noticeUnconfirmed, skillKey } from "@web/skills.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { createSwitchSaves, mayHaveSaved, type SaveResult } from "@/lib/runes/switch-saves.svelte.ts";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import RowNoteLine from "@/components/app/config-dialog-row-note.svelte";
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
    /** A state failed to save after the dialog closed. */
    onNotice?: (text: string) => void;
  };
  let { open, cwd, sessionId, commands, changed = 0, engine, config, request, onRun, onClose, onNotice }: Props = $props();

  let skills = $state.raw<SkillRow[]>([]);
  let errors = $state.raw<NonNullable<SkillsResult["errors"]>>([]);
  let loading = $state(true);
  let loadError = $state<string>();
  let notice = $state<string>();
  let filter = $state("");

  /** The state is saved, but not in use yet. */
  const savedLater = () => (config?.texts ? noticeUnconfirmed() : t("session.skillsDialog.savedLater"));

  const saves = createSwitchSaves<SkillState, SkillsSetStateResult>();
  /** A save of another project or Engine never marks a row here. */
  const keyOf = (s: SkillRow) => `${engine ?? ""}\0${cwd}\0${skillKey(s)}`;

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
      errors = r.errors ?? [];
      for (const s of r.skills) saves.seen(keyOf(s), s.state);
    } catch (e) {
      if (n < shown) return;
      shown = n;
      loadError = (e as Error).message || t("session.skillsDialog.loadFailedShort");
    } finally {
      if (n === shown) loading = false;
    }
  }

  // The app rebuilds the whole props object on any change (lazy-dialog.svelte): effects watch these, which change only with their value.
  const scope = $derived(open ? JSON.stringify([cwd, sessionId, engine]) : undefined);
  const rev = $derived(changed);
  $effect(() => {
    if (!scope) return;
    untrack(() => {
      skills = [];
      errors = [];
      loading = true;
      saves.clearNotes();
      notice = undefined;
      filter = "";
      void load();
    });
  });
  // The folder was reloaded (config.changed): the saved-for-later text no longer holds.
  $effect(() => {
    const c = rev;
    untrack(() => {
      if (!open || !c) return;
      if (notice === savedLater()) notice = undefined;
      void load();
    });
  });

  /** Cycles a skill's state: the row shows the next one at the click, the save runs behind it. */
  function change(skill: SkillRow) {
    const state = nextState(skill.state, config?.skillStates);
    const msg = { type: "skills.setState", ...base, name: skill.name, state, ...(skill.handles && { handles: skill.handles }) } as const;
    const key = keyOf(skill);
    void saves.set(key, { value: state, save: () => request<SkillsSetStateResult>(msg), done: (value, r) => saved(skill, value, key, r) });
  }
  function saved(skill: SkillRow, wanted: SkillState, key: string, r: SaveResult<SkillsSetStateResult>) {
    let note: { kind: "error" | "warning"; text: string } | undefined;
    if (!r.ok) {
      note =
        (r.error as RequestError).code === "cli_timeout"
          ? { kind: "warning", text: noticeSlow() }
          : { kind: "error", text: t("session.configDialog.switchFailed", { name: skill.displayName, error: r.error.message || t("session.skillsDialog.changeFailed") }) };
    }
    if (!open || key !== keyOf(skill)) {
      if (note) onNotice?.(note.kind === "warning" ? `${skill.displayName}: ${note.text}` : note.text);
      return;
    }
    // A list asked before the save ended is older than the save.
    shown = sent + 1;
    if (r.ok) {
      // Only this row: another one may still be saving.
      const row = r.reply.skills.find((s) => skillKey(s) === skillKey(skill));
      if (row) skills = skills.map((s) => (skillKey(s) === skillKey(skill) ? row : s));
      if (config) notice = r.reply.confirmed ? undefined : savedLater();
      else if (!r.reply.confirmed) saves.note(key, { kind: "warning", text: noticeUnconfirmed(), wanted });
      return void load();
    }
    // `load()` drops the note if the save had arrived all the same (the connection dropped before the reply).
    saves.note(key, note && { ...note, wanted: mayHaveSaved(r.error) ? wanted : undefined });
    void load();
  }

  const view = $derived(
    skills.map((s) => {
      const state = saves.wanted.get(keyOf(s));
      return state === undefined ? s : { ...s, state };
    }),
  );
  const rows = $derived(buildRows(commands, view, filter, config?.texts?.skillPrefix));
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
  {#if notice}<Banner kind="warning">{notice}</Banner>{/if}
  {#if config?.gaps.skillTokens}<p class="text-muted-foreground text-sm" data-testid="skills-tokens-gap">{config.gaps.skillTokens}</p>{/if}
  {#if loading && commands.length}<p class="text-muted-foreground text-sm">{t("session.skillsDialog.loadingSkills")}</p>{/if}
  {#if loading && !commands.length}<p class="text-muted-foreground text-sm">{t("session.skillsDialog.loadingCommands")}</p>{/if}
  {#if !loading && !rows.length}
    <p class="py-6 text-center text-muted-foreground text-sm">{none || !filter.trim() ? t("session.skillsDialog.none") : t("session.skillsDialog.noMatch")}</p>
  {/if}
  <div class="flex flex-col gap-px" data-testid="skills-list">
    {#each rows as r (r.id)}
      {@const note = r.skill && saves.notes.get(keyOf(r.skill))}
      <SkillRowView row={r} saving={!!r.skill && saves.wanted.has(keyOf(r.skill))} engineStates={!!config} onRun={(c) => (onRun(choose(c)), onClose())} onChange={change} />
      {#if note}<RowNoteLine {note} />{/if}
    {/each}
  </div>
  {#if errors.length}
    <ul class="flex flex-col gap-1 text-[13px] text-muted-foreground" data-testid="skills-errors">
      {#each errors as e (e.path)}<li class="[overflow-wrap:anywhere]"><span class="font-mono">{e.path}</span>: {e.message}</li>{/each}
    </ul>
  {/if}
</ConfigDialog>
