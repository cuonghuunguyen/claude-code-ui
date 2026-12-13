<script lang="ts">
  // Command palette (Ctrl+K / Ctrl+Shift+P, Cmd on macOS): app actions with their shortcuts and the sessions, like OpenCode's palette.
  import { MIN_SEARCH_CHARS } from "@claude-ui/protocol";
  import CheckIcon from "@lucide/svelte/icons/check";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import FileIcon from "@lucide/svelte/icons/file";
  import SearchIcon from "@lucide/svelte/icons/search";
  import { isImeKey } from "@web/ime.ts";
  import { fileItems, matchItems, messageItems, SEARCH_DEBOUNCE_MS, startRow, type MessageSearch } from "@web/palette-logic.ts";
  import type { PaletteItem } from "@web/palette-types.ts";
  import { keyLabels } from "@web/shortcuts.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import ProjectAvatar from "../chrome/tabs-bar-project-avatar.svelte";
  import type { Messages } from "./palette.types.ts";

  /**
   * The list is the one the palette opened with: a row does not vanish under the cursor when, e.g., the turn ends (Stop).
   * `start` opens a page directly, e.g. Ctrl+' opens the model page. Choosing an item runs it after the palette closes.
   * `files`: with a shown session a query also searches its files (`fs.search`), like OpenCode's session palette.
   */
  interface Props {
    items: PaletteItem[];
    start?: string;
    files?: { search: (query: string) => Promise<string[]>; open: (path: string) => void };
    /** Content search (`sessions.search`): a query of 2+ chars lists the messages that contain it. */
    messages?: Messages;
    /** Rows fetched once the first query is typed (they are search-only), e.g. the project's MCP servers. */
    more?: () => Promise<PaletteItem[]>;
    onClose: () => void;
  }

  let { items: openedWith, start, files, messages, more, onClose }: Props = $props();

  // Not reactive on purpose: the list the palette opened with.
  // svelte-ignore state_referenced_locally
  const opened = openedWith;
  // svelte-ignore state_referenced_locally
  const startItem = opened.find((i) => i.id === start);
  const initial = startItem && "page" in startItem ? startItem.page : undefined;
  let fetched = $state.raw<PaletteItem[]>([]);
  // Before the sessions, which a broad query fills up.
  const at = opened.findIndex((i) => i.groupId === "app.palette.groupSessions");
  const items = $derived(fetched.length ? (at < 0 ? [...opened, ...fetched] : [...opened.slice(0, at), ...fetched, ...opened.slice(at)]) : opened);
  const isStart = $derived(!!items.find((i) => i.id === start));
  let page = $state.raw(initial);
  let query = $state("");
  let active = $state(initial ? startRow(initial.items) : 0);
  let found = $state.raw<{ query: string; paths: string[] }>();
  // svelte-ignore state_referenced_locally
  let all = $state(!messages?.cwd);
  let msgs = $state.raw<MessageSearch>();
  let searched = false;
  let input = $state<HTMLInputElement>();
  let listEl = $state<HTMLDivElement>();
  const q = $derived(query.trim());
  const shown = $derived([
    ...matchItems(page?.items ?? items, query),
    ...(!page && files && q && found?.query === q ? fileItems(found.paths, files.open) : []),
    ...(!page && messages && msgs ? messageItems(msgs, messages, (v) => (all = v)) : []),
  ]);
  const placeholder = $derived(
    page?.placeholder ??
      (files
        ? messages ? t("app.palette.placeholderAll") : t("app.palette.placeholderFiles")
        : messages ? t("app.palette.placeholderMessages") : t("app.palette.placeholder")),
  );
  const groups = $derived([...new Map(shown.map((i) => [i.groupId, i.group])).entries()]);

  $effect(() => {
    input?.focus();
  });
  let asked = false;
  $effect(() => {
    if (!q || !more || asked) return;
    asked = true;
    // A failed fetch leaves those rows out.
    more().then((rows) => (fetched = rows), () => {});
  });
  $effect(() => {
    if (page || !files || !q) return;
    let current = true;
    const query = q;
    // A failed search leaves the Files group out; commands and sessions still show.
    files.search(query).then((paths) => current && (found = { query, paths }), () => {});
    return () => void (current = false);
  });
  $effect(() => {
    const m = messages;
    const query = q;
    const scope = all;
    if (page || !m || query.length < MIN_SEARCH_CHARS) {
      msgs = undefined;
      return;
    }
    let current = true;
    const update = (f: (m: MessageSearch) => MessageSearch) => current && (msgs = msgs && f(msgs));
    const timer = setTimeout(() => {
      searched = true;
      msgs = { query, all: scope, results: [] };
      m.search(query, scope ? undefined : m.cwd, (r) => update((s) => ({ ...s, results: [...s.results, r] }))).then(
        (done) => update((s) => ({ ...s, done })),
        (e: Error) => update((s) => ({ ...s, error: e.message })),
      );
    }, SEARCH_DEBOUNCE_MS);
    // Late results of an older query are dropped here; the daemon stops its scan when the next request arrives.
    return () => (clearTimeout(timer), void (current = false));
  });
  // An empty query stops the running scan in the daemon.
  $effect(() => () => void (searched && messages?.search("", undefined, () => {}).catch(() => {})));
  // On a move only: the palette re-renders with every session event, which must not scroll the list.
  $effect(() => {
    void [active, page];
    listEl?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  });

  const choose = (item: PaletteItem | undefined) => {
    if (!item || item.disabled) return;
    if (item.keep && "run" in item) return item.run();
    if ("page" in item) {
      page = item.page;
      query = "";
      active = startRow(item.page.items);
      return;
    }
    onClose();
    item.run();
  };

  // Window capture, as in quick open: the palette owns these keys wherever focus is, so Esc never interrupts the turn.
  const onKeyDown = (e: KeyboardEvent) => {
    if (isImeKey(e)) return;
    const n = shown.length;
    const keys: Record<string, () => void> = {
      ArrowDown: () => n && (active = (active + 1) % n),
      ArrowUp: () => n && (active = (active - 1 + n) % n),
      Enter: () => choose(shown[active]),
      Escape: onClose,
      Tab: () => {},
      // Back from a page to the commands.
      ...(page && !query && !isStart && { Backspace: () => ((page = undefined), (active = 0)) }),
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
</script>

{#snippet highlight(text: string, q: string)}
  {@const i = text.toLowerCase().indexOf(q.toLowerCase())}
  {#if i < 0}{text}{:else}{text.slice(0, i)}<mark class="bg-transparent font-medium text-foreground">{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}{/if}
{/snippet}

<div class="fixed inset-0 z-50 flex justify-center px-3 pt-[max(48px,calc((100dvh-480px)/2))]">
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="absolute inset-0 bg-overlay" onclick={onClose} aria-hidden="true" data-testid="palette-backdrop"></div>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_interactive_supports_focus -->
  <div
    role="dialog"
    aria-modal="true"
    aria-label={t("app.palette.title")}
    class="relative flex max-h-[min(100dvh-96px,480px)] min-h-70 w-full max-w-160 flex-col self-start rounded-2xl border bg-popover text-popover-foreground shadow-floating"
    data-testid="palette"
    data-part="palette"
    onmousedown={(e) => e.target !== input && e.preventDefault()}
  >
    <div class="p-1.5">
      <label class="flex h-9 items-center gap-2 rounded-md bg-secondary/60 pl-3 pr-2 focus-within:bg-secondary hover:bg-secondary">
        <SearchIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
        <input
          bind:this={input}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={shown.length ? `palette-${active}` : undefined}
          aria-label={placeholder}
          {placeholder}
          autocomplete="off"
          spellcheck={false}
          class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground max-md:text-base"
          value={query}
          oninput={(e) => ((query = e.currentTarget.value), (active = 0))}
          data-testid="palette-input"
        />
      </label>
    </div>
    {#if !shown.length}
      <p class="grid min-h-30 flex-1 place-items-center text-muted-foreground" role="status">
        {msgs && !msgs.done && !msgs.error ? t("app.palette.searchingMessages") : t("app.palette.noResults")}
      </p>
    {:else}
      <div bind:this={listEl} id="palette-list" role="listbox" aria-label={page?.placeholder ?? t("app.palette.groupCommands")} class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1.5 pt-1.5 pb-2 leading-4 [scrollbar-width:none]">
        {#each groups as [gid, g] (gid)}
          <div role="group" aria-label={g} class="flex flex-col gap-px">
            <div role="presentation" class="my-1.5 px-3 text-muted-foreground">{g}</div>
            {#each shown as item, i (item.id)}
              {#if item.groupId === gid}
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
                <div
                  id={`palette-${i}`}
                  role="option"
                  aria-selected={i === active}
                  aria-disabled={item.disabled || undefined}
                  data-id={item.id}
                  title={item.snippet ? `${item.title} — ${item.snippet.text}` : item.title}
                  class={`flex shrink-0 ${item.disabled ? "cursor-default opacity-50" : "cursor-pointer"} items-center gap-2 rounded-md px-3 aria-selected:bg-accent ${item.snippet ? "min-h-12 py-1.5 pointer-coarse:min-h-14" : "h-9 pointer-coarse:h-11"}`}
                  onmousemove={() => i !== active && (active = i)}
                  onclick={() => choose(item)}
                >
                  {#if item.cwd}
                    <span class="relative shrink-0">
                      {#if item.open}<span class="-translate-y-1/2 absolute top-1/2 right-[calc(100%+4px)] h-3 w-0.5 rounded-[2px] bg-border" data-testid="open-marker" aria-label={t("app.palette.openInTab")}></span>{/if}
                      <ProjectAvatar cwd={item.cwd} />
                    </span>
                  {/if}
                  {#if item.path}
                    <FileIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
                    <span class="flex min-w-0 flex-1">
                      <span class="truncate text-muted-foreground">{item.path.slice(0, item.path.lastIndexOf("/") + 1)}</span>
                      <span class="shrink-0 font-medium">{item.path.slice(item.path.lastIndexOf("/") + 1)}</span>
                    </span>
                  {:else}
                    <!-- A long title truncates before the description gives up all its room. -->
                    <span class={item.snippet ? "flex min-w-0 flex-1 flex-col gap-0.5" : "flex min-w-0 flex-1 items-baseline gap-2"}>
                      <span class="min-w-0 truncate font-medium" data-testid="palette-title">{item.title}</span>
                      <!-- Message hits: the snippet on its own line, so the match stays in view at 390px. -->
                      {#if item.snippet}
                        <span class="min-w-0 truncate text-muted-foreground" data-testid="palette-snippet">{@render highlight(item.snippet.text, item.snippet.query)}</span>
                      {/if}
                      {#if item.description}<span class="min-w-0 shrink-[2] truncate text-muted-foreground">{item.description}</span>{/if}
                    </span>
                  {/if}
                  {#if item.meta}
                    <span class="shrink-0 text-muted-foreground tabular-nums" data-testid="palette-meta">{item.meta}</span>
                  {/if}
                  {#if item.checked}<CheckIcon class="size-4 shrink-0" aria-label={t("app.palette.current")} />{/if}
                  {#if item.keys}
                    <!-- OpenCode KeybindV2 chips: one 14px chip per key (no padding, 2px apart), 11px uppercase. Hidden on touch screens, which have no keyboard. -->
                    <kbd class="flex shrink-0 gap-0.5 font-sans pointer-coarse:hidden" data-testid="keybind">
                      {#each keyLabels(item.keys) as k}
                        <span class="grid h-3.5 min-w-3.5 place-items-center rounded-xs bg-kbd font-medium text-[11px] text-muted-foreground uppercase leading-none">{k}</span>
                      {/each}
                    </kbd>
                  {/if}
                  {#if "page" in item}<ChevronRightIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />{/if}
                </div>
              {/if}
            {/each}
          </div>
        {/each}
      </div>
    {/if}
  </div>
</div>
