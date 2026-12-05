<script lang="ts">
  // Keyboard shortcuts dialog (docs/spec.md "Keyboard shortcuts"): every shortcut by group, a filter, and a recorder to rebind one (per browser).
  import { bind, bindingError, conflictOf, getOverrides, isChanged, pressError, resetAll, resetBinding, specFromEvent, subscribeKeymap } from "@web/keymap.ts";
  import { PREFIX_KEYS } from "@web/leader.ts";
  import { FORMAT_KEYS } from "@web/markdown-format.ts";
  import { groupTitle, prefixTitle, shortcutTitle } from "@web/shortcut-titles.ts";
  import { IS_MAC, SHORTCUTS, keyLabels, shortcutById, type ShortcutGroup } from "@web/shortcuts.ts";
  import type { Key } from "@web/i18n.ts";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import { external } from "@/lib/external.svelte";
  import { locale, t } from "@/lib/runes/i18n.svelte";
  import { keymap } from "@/lib/runes/keymap.svelte";

  interface Props {
    open: boolean;
    onClose: () => void;
    /** Opens recording on this command's row (the key promoter's "Assign a shortcut…"). */
    edit?: string;
  }

  let { open, onClose, edit }: Props = $props();

  const GROUPS: ShortcutGroup[] = ["General", "Tabs", "Panels", "Session", "Prefix"];
  const btn = "rounded-md px-2 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 max-md:min-w-11 h-7";
  const rowClass = "flex min-h-9 items-center gap-2 border-t py-1 max-md:min-h-11";
  /** Fixed keys of other places: shown, not editable. */
  const FIXED: { title: Key; spec: string }[] = [
    { title: "shortcuts.fixed.stop", spec: "escape" },
    { title: "shortcuts.fixed.mode", spec: "shift+tab" },
  ];

  const specOf = keymap();
  const overrides = external(subscribeKeymap, getOverrides);
  const changed = (id: string) => (void overrides.current, isChanged(id));
  const lang = locale();

  let filter = $state("");
  let recording = $state<string>();
  let pending = $state.raw<{ id: string; spec: string; with: { id?: string; title: string } }>();
  let error = $state<string>();
  let refocus = $state<string>();

  let filterEl = $state<HTMLInputElement>();
  const editEls = new Map<string, HTMLButtonElement>();

  const stop = () => {
    recording = undefined;
    pending = undefined;
    error = undefined;
  };

  // The filter (or the Edit button of the command to assign) takes the focus once when the dialog opens (after the dialog's own focus move), not on each render.
  $effect(() => {
    if (!open) return;
    const target = edit;
    if (target && shortcutById(target)) recording = target;
    // The popup mounts and takes its own focus after the effect: retry until its content exists (bits-ui moves focus on a later tick).
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const focusIt = () => {
      const b = target ? editEls.get(target) : undefined;
      if (b) return (b.scrollIntoView?.({ block: "nearest" }), b.focus());
      if (filterEl && (!target || tries >= 19)) return filterEl.focus();
      if (++tries < 20) timer = setTimeout(focusIt, 5);
    };
    timer = setTimeout(focusIt, 0);
    return () => clearTimeout(timer);
  });

  // Reset, Replace and Cancel unmount the focused button: the focus moves to the row's Edit button, or the filter when the row is filtered out.
  $effect(() => {
    if (!refocus) return;
    (editEls.get(refocus) ?? filterEl)?.focus();
    refocus = undefined;
  });
  $effect(() => {
    if (!open) {
      stop();
      filter = "";
    }
  });

  // The recorder takes the next key press before the dialog or the app sees it.
  $effect(() => {
    const id = recording;
    if (!id) return;
    const onKey = (e: KeyboardEvent) => {
      const spec = specFromEvent(e);
      if (!spec) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (spec === "escape") return stop();
      if (spec === "backspace" || spec === "delete") return (bind(id, null), stop());
      const bad = pressError(e) ?? bindingError(spec);
      if (bad) return ((pending = undefined), (error = bad));
      const clash = conflictOf(id, spec, IS_MAC, e);
      // A prompt box key cannot be taken over; another shortcut can (Replace).
      if (clash) return ((error = undefined), (pending = { id, spec, with: clash }));
      bind(id, spec);
      stop();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const q = $derived(filter.trim().toLowerCase());
  const shows = (title: string, spec?: string) => !q || title.toLowerCase().includes(q) || (!!spec && keyLabels(spec, false).join("+").toLowerCase().includes(q)) || (!!spec && keyLabels(spec).join("").toLowerCase().includes(q));
  const groups = $derived(
    GROUPS.map((g) => ({
      title: groupTitle(g, lang.locale),
      shortcuts: SHORTCUTS.filter((s) => s.group === g && shows(shortcutTitle(s.id, lang.locale), specOf(s.id))),
      prefix: g === "Prefix" ? PREFIX_KEYS.filter((p) => shows(prefixTitle(p.id, lang.locale), p.key)) : [],
    })).filter((g) => g.shortcuts.length + g.prefix.length > 0),
  );
  const formats = $derived((Object.entries(FORMAT_KEYS) as [keyof typeof FORMAT_KEYS, string][]).filter(([name, spec]) => shows(t(`shortcuts.format.${name}`), spec)));
  const fixed = $derived(FIXED.filter((f) => shows(t(f.title), f.spec)));

  // `{@const}` values of the template re-read `pending`: copy what the handler needs before `stop()` clears it.
  const replace = (c: { id: string; spec: string; with: { id?: string } }) => {
    const [id, spec, other] = [c.id, c.spec, c.with.id];
    if (other) bind(other, null);
    bind(id, spec);
    stop();
    refocus = id;
  };
  const cancel = (id: string) => {
    stop();
    refocus = id;
  };

  const attachEdit = (id: string) => (b: HTMLButtonElement) => {
    editEls.set(id, b);
    return () => void editEls.delete(id);
  };
</script>

{#snippet chips(spec?: string)}
  {#if spec}
    <kbd class="flex shrink-0 gap-0.5 font-sans">
      {#each keyLabels(spec) as k}
        <span class="grid h-5 min-w-5 place-items-center rounded-xs bg-kbd px-1 font-medium text-[11px] text-muted-foreground uppercase leading-none">{k}</span>
      {/each}
    </kbd>
  {:else}
    <span class="text-faint text-xs">{t("shortcuts.notSet")}</span>
  {/if}
{/snippet}

{#snippet footer()}
  <span class="flex-1 text-muted-foreground text-xs">{t("shortcuts.kept")}</span>
  <button type="button" class={`${btn} border`} onclick={() => (resetAll(), stop())} data-testid="shortcuts-reset-all">{t("shortcuts.resetAll")}</button>
{/snippet}

<ConfigDialog title={t("shortcuts.title")} {open} {onClose} testId="shortcuts-dialog" {footer}>
  <input
    type="search"
    bind:this={filterEl}
    value={filter}
    oninput={(e) => (filter = e.currentTarget.value)}
    placeholder={t("shortcuts.filter")}
    aria-label={t("shortcuts.filterLabel")}
    class="h-8 shrink-0 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
    data-testid="shortcuts-filter"
  />
  {#each groups as g (g.title)}
    <section aria-label={g.title} class="flex flex-col">
      <h3 class="pb-1 font-medium text-[13px] text-muted-foreground">{g.title}</h3>
      {#each g.shortcuts as s (s.id)}
        {@const title = shortcutTitle(s.id, lang.locale)}
        <div class={`${rowClass} flex-wrap`} data-testid={`shortcut-row-${s.id}`}>
          <span class="min-w-0 flex-1 text-sm">{title}</span>
          {#if recording === s.id}
            <span role="status" class="text-sm" data-testid="shortcut-recording">{t("shortcuts.recording")}</span>
          {:else}
            {@render chips(specOf(s.id))}
          {/if}
          <button type="button" {@attach attachEdit(s.id)} class={btn} onclick={() => (stop(), (recording = s.id))} aria-label={t("shortcuts.editLabel", { title })} data-testid={`shortcut-edit-${s.id}`}>{t("shortcuts.edit")}</button>
          {#if changed(s.id)}
            <button type="button" class={btn} onclick={() => (resetBinding(s.id), stop(), (refocus = s.id))} aria-label={t("shortcuts.resetLabel", { title })} data-testid={`shortcut-reset-${s.id}`}>{t("shortcuts.reset")}</button>
          {/if}
          {#if recording === s.id && error}
            <p role="alert" class="basis-full text-destructive text-xs" data-testid="shortcut-error">{error}</p>
          {/if}
          {#if pending?.id === s.id}
            {@const p = pending!}
            <p role="alert" class="flex basis-full flex-wrap items-center gap-2 text-xs" data-testid="shortcut-conflict">
              <span class="flex-1">{t("shortcuts.usedBy", { title: p.with.title })}</span>
              {#if p.with.id}
                <button type="button" class={`${btn} border`} onclick={() => replace(p)} data-testid="shortcut-replace">{t("shortcuts.replace")}</button>
              {/if}
              <button type="button" class={`${btn} border`} onclick={() => cancel(p.id)} data-testid="shortcut-cancel">{t("shortcuts.cancel")}</button>
            </p>
          {/if}
        </div>
      {/each}
      {#each g.prefix as p (p.key)}
        <div class={rowClass}>
          <span class="min-w-0 flex-1 text-sm">{prefixTitle(p.id, lang.locale)}</span>
          <span class="text-faint text-xs">{t("shortcuts.then")}</span>
          {@render chips(p.key === "1-9" ? "1-9" : p.key)}
        </div>
      {/each}
    </section>
  {/each}
  {#if formats.length}
    <section aria-label={t("shortcuts.inPrompt")} class="flex flex-col">
      <h3 class="pb-1 font-medium text-[13px] text-muted-foreground">{t("shortcuts.inPrompt")}</h3>
      {#each formats as [name, spec] (name)}
        <div class={rowClass}>
          <span class="min-w-0 flex-1 text-sm capitalize">{t(`shortcuts.format.${name}`)}</span>
          {@render chips(spec)}
        </div>
      {/each}
    </section>
  {/if}
  {#if fixed.length}
    <section aria-label={t("shortcuts.fixed")} class="flex flex-col">
      <h3 class="pb-1 font-medium text-[13px] text-muted-foreground">{t("shortcuts.fixed")}</h3>
      {#each fixed as f (f.title)}
        <div class={rowClass}>
          <span class="min-w-0 flex-1 text-sm">{t(f.title)}</span>
          {@render chips(f.spec)}
        </div>
      {/each}
    </section>
  {/if}
</ConfigDialog>
