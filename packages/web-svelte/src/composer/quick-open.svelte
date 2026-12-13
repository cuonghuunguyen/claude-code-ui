<script lang="ts">
  // Quick open (Ctrl+P / Cmd+P): fuzzy file search over the session's project through `fs.search`, like OpenCode's file dialog.
  import AtSignIcon from "@lucide/svelte/icons/at-sign";
  import SearchIcon from "@lucide/svelte/icons/search";
  import { isImeKey } from "@web/ime.ts";
  import { mod } from "@web/quick-open-key.ts";
  import { Button } from "@/components/ui/button";
  import FileIcon from "@/components/app/file-icon.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Paths are relative to the session cwd, best first. Enter opens the active file (Alt+Enter or a middle click: as a tab); Ctrl/Cmd+Enter or a row's @ button inserts `@path`.
   * Not `connected`, it says so and searches once the daemon is back; a failed search offers Retry (button or Enter). */
  interface Props {
    connected: boolean;
    onSearch: (query: string) => Promise<string[]>;
    /** A file link with a bare name that matches several files: the list opens already filtered. */
    initialQuery?: string;
    onOpen: (path: string) => void;
    onMention: (path: string) => void;
    /** Alt+Enter or a middle click on a row (GH-399): the file as a main-area tab. */
    onOpenTab?: (path: string) => void;
    onClose: () => void;
  }

  let { connected, onSearch, initialQuery = "", onOpen, onMention, onOpenTab, onClose }: Props = $props();

  // svelte-ignore state_referenced_locally
  let query = $state(initialQuery);
  let found = $state.raw<{ query: string; paths: string[]; error?: string }>();
  let active = $state(0);
  let attempt = $state(0);
  const retry = () => ((found = undefined), (attempt += 1));
  let input = $state<HTMLInputElement>();
  // Folders are for @-mentions; quick open opens files.
  const paths = $derived((found?.paths ?? []).filter((p) => !p.endsWith("/")));

  $effect(() => {
    input?.focus();
  });
  $effect(() => {
    const q = query;
    void attempt;
    if (!connected) {
      found = { query: q, paths: [], error: t("app.quickOpen.notConnected") };
      return;
    }
    let current = true;
    onSearch(q)
      .then((p) => current && ((found = { query: q, paths: p }), (active = 0)))
      .catch((err: Error) => current && (found = { query: q, paths: [], error: t("app.quickOpen.failed", { message: err.message }) }));
    return () => void (current = false);
  });
  const canRetry = $derived(connected && !!found?.error);

  // Window capture: the dialog owns these keys wherever focus is (a click on the title or empty space moves it to body),
  // so Esc never reaches SessionPane's interrupt listener while quick open is shown.
  const onKeyDown = (e: KeyboardEvent) => {
    if (isImeKey(e)) return;
    const n = paths.length;
    // Only results for the typed query, so Enter never acts on a path the user has typed past.
    const pick = found?.query === query ? paths[active] : undefined;
    const keys: Record<string, () => void> = {
      ArrowDown: () => n && (active = (active + 1) % n),
      ArrowUp: () => n && (active = (active - 1 + n) % n),
      Enter: () => (pick ? (e.ctrlKey || e.metaKey ? onMention(pick) : e.altKey && onOpenTab ? onOpenTab(pick) : onOpen(pick)) : canRetry && retry()),
      Escape: onClose,
      Tab: () => {}, // the search box is the only focus stop
    };
    if (!keys[e.key]) return e.target !== input && input?.focus();
    e.preventDefault();
    e.stopPropagation();
    keys[e.key]!();
  };
  $effect(() => {
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });

  // On a move only (the active row scrolls into view).
  const scrollActive = (el: HTMLElement, on: boolean) => {
    if (on) el.scrollIntoView?.({ block: "nearest" });
  };
</script>

<div class="fixed inset-0 z-50 flex justify-center px-3 pt-[max(48px,calc((100dvh-480px)/2))]">
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="absolute inset-0 bg-overlay" onclick={onClose} aria-hidden="true" data-testid="quick-open-backdrop"></div>
  <!-- The search box is the only focus stop: a click elsewhere in the dialog leaves focus there. -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_interactive_supports_focus -->
  <div
    role="dialog"
    aria-modal="true"
    aria-label={t("app.quickOpen.title")}
    class="relative flex max-h-[min(100dvh-96px,480px)] self-start min-h-70 w-full max-w-160 flex-col rounded-2xl border bg-popover text-popover-foreground shadow-floating"
    data-testid="quick-open"
    onmousedown={(e) => e.target !== input && e.preventDefault()}
  >
    <div class="p-1.5">
      <label class="flex h-9 items-center gap-2 rounded-md bg-secondary/60 pl-3 pr-2 focus-within:bg-secondary hover:bg-secondary">
        <SearchIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
        <input
          bind:this={input}
          role="combobox"
          aria-expanded="true"
          aria-controls="quick-open-list"
          aria-activedescendant={paths.length ? `quick-open-${active}` : undefined}
          aria-label={t("app.quickOpen.search")}
          placeholder={t("app.quickOpen.search")}
          autocomplete="off"
          spellcheck={false}
          class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground max-md:text-base"
          value={query}
          oninput={(e) => (query = e.currentTarget.value)}
          data-testid="quick-open-input"
        />
      </label>
    </div>
    {#if !found || !paths.length}
      <div class="flex min-h-30 flex-1 flex-col items-center justify-center gap-2 px-3 text-center text-muted-foreground" role="status">
        <p>{found ? (found.error ?? t("app.quickOpen.none")) : t("app.quickOpen.searching")}</p>
        {#if canRetry}
          <Button variant="outline" size="sm" class="pointer-coarse:h-11" onclick={retry}>{t("app.quickOpen.retry")}</Button>
        {/if}
      </div>
    {:else}
      <ul id="quick-open-list" role="listbox" aria-labelledby="quick-open-group" class="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-1.5 pt-1.5 pb-2">
        <li id="quick-open-group" role="presentation" class="my-1.5 shrink-0 px-3 leading-4 font-normal text-muted-foreground">{t("app.quickOpen.files")}</li>
        {#each paths as p, i (p)}
          {@const slash = p.lastIndexOf("/")}
          <!-- Mouse movement, not a row scrolling under a still pointer, picks the active row. -->
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
          <li
            id={`quick-open-${i}`}
            role="option"
            aria-selected={i === active}
            aria-label={p}
            data-path={p}
            title={p}
            {@attach (el) => scrollActive(el, i === active)}
            class="group flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-md pl-3 pr-1 aria-selected:bg-accent pointer-coarse:h-11"
            onmousemove={() => i !== active && (active = i)}
            onclick={() => onOpen(p)}
            onmousedown={(e) => e.button === 1 && onOpenTab && e.preventDefault()}
            onauxclick={(e) => e.button === 1 && onOpenTab && (e.preventDefault(), onOpenTab(p))}
          >
            <FileIcon path={p} class="size-4 shrink-0" />
            <span class="flex min-w-0 flex-1 leading-4 font-normal">
              <span class="truncate text-muted-foreground">{p.slice(0, slash + 1)}</span>
              <span class="shrink-0 font-medium">{p.slice(slash + 1)}</span>
            </span>
            <button
              type="button"
              tabindex="-1"
              aria-label={t("app.quickOpen.insert", { path: p })}
              title={t("app.quickOpen.insertKey", { path: p, key: `${mod}Enter` })}
              class="grid size-7 shrink-0 place-items-center rounded-sm text-faint opacity-0 hover:bg-accent hover:text-foreground group-hover:opacity-100 group-aria-selected:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100"
              onclick={(e) => (e.stopPropagation(), onMention(p))}
              data-testid="quick-open-mention"
            >
              <AtSignIcon class="size-4" />
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</div>
