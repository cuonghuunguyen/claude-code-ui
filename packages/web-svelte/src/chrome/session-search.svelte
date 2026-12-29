<script lang="ts">
  // The sidebar's session search box: filter tags (chips) and free text in one field; `@` opens the filter names, a name opens its values.
  import SearchIcon from "@lucide/svelte/icons/search";
  import XIcon from "@lucide/svelte/icons/x";
  import { addTag, parseSessionQuery, tagLabel, type FilterKey, type FilterTag } from "@web/session-filters.ts";
  import type { ValueInputs } from "@web/session-suggest.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  type Option = { id: string; label: string; desc?: string };

  interface Props {
    tags: FilterTag[];
    text: string;
    onChange: (tags: FilterTag[], text: string) => void;
    inputRef?: HTMLInputElement | null /* bindable: ref -> $bindable element */;
    values: () => ValueInputs;
    /** The box lost the focus (after a typed filter became a tag). */
    onLeave?: () => void;
  }

  let { tags, text, onChange, inputRef = $bindable(null), values, onLeave }: Props = $props();

  /** The tags found in `raw` (complete tokens only unless `complete`) added to `tags`; the text without them. Undefined when there is none. */
  function absorb(current: FilterTag[], raw: string, complete: boolean): { tags: FilterTag[]; text: string } | undefined {
    const p = parseSessionQuery(raw, complete);
    if (!p.tags.length) return undefined;
    return { tags: p.tags.reduce(addTag, current), text: p.text && /\s$/.test(raw) ? `${p.text} ` : p.text };
  }

  const listId = $props.id();
  let caret = $state(0);
  let selected = $state(0);
  // The list the user closed with Escape stays closed until the text or the caret moves.
  let closed = $state<string>();
  let focused = $state(false);
  let pending: number | undefined;
  // The caret goes where the last programmatic change put it, once the text is in the field.
  $effect(() => {
    void text;
    void tags;
    if (pending === undefined) return;
    inputRef?.setSelectionRange(pending, pending);
    caret = pending;
    pending = undefined;
  });
  // A controlled field: a change the owner did not take is put back.
  $effect(() => {
    if (inputRef && inputRef.value !== text) inputRef.value = text;
  });

  // The suggestion logic is a lazy chunk, fetched on the first `@` at the caret.
  let suggest = $state.raw<typeof import("@web/session-suggest.ts")>();
  const wantsList = $derived(focused && /(?:^|\s)@[^\s=]*(?:=\S*|="[^"]*)?$/.test(text.slice(0, caret)));
  $effect(() => {
    if (wantsList && !suggest) void import("@web/session-suggest.ts").then((m) => (suggest = m));
  });
  const token = $derived(focused && suggest ? suggest.activeFilterToken(text, caret) : undefined);
  const options = $derived.by<Option[]>(() => {
    if (!token || !suggest) return [];
    return token.stage === "name"
      ? suggest.filterNames(token.query).map((k) => ({ id: k, label: `@${k}`, desc: suggest!.filterDesc(k, values().engines) }))
      : suggest.filterValues(token.key, token.query, suggest.valueContext(values()), tags).map((v) => ({ id: v.value, label: v.label }));
  });
  const open = $derived(options.length > 0 && closed !== `${text}|${caret}`);
  const at = $derived(Math.min(selected, Math.max(options.length - 1, 0)));
  const optionId = (i: number) => `${listId}-${i}`;

  const move = (to: string, tagList = tags, where = to.length) => {
    pending = where;
    selected = 0;
    onChange(tagList, to);
  };
  const pick = (o: Option) => {
    if (!token) return;
    if (token.stage === "name") return move(`${text.slice(0, token.start)}@${o.id}=${text.slice(caret)}`, tags, token.start + o.id.length + 2);
    const before = text.slice(0, token.start);
    const after = text.slice(caret);
    const rest = /\s$/.test(before) && /^\s/.test(after) ? before + after.slice(1) : before + after;
    move(rest, addTag(tags, { key: token.key as FilterKey, value: o.id }), before.length);
  };
  const complete = () => {
    const found = absorb(tags, text, true);
    if (found) move(found.text, found.tags);
    return !!found;
  };

  const onKeyDown = (e: KeyboardEvent & { currentTarget: HTMLInputElement }) => {
    if (e.isComposing) return;
    if (open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        selected = (at + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length;
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(options[at]!);
        return;
      }
      if (e.key === "Escape") {
        // Closes the list only: a native search field would also clear its text.
        e.preventDefault();
        e.stopPropagation();
        closed = `${text}|${caret}`;
        return;
      }
    }
    if (e.key === "Enter" && complete()) e.preventDefault();
    if (e.key === "Backspace" && !text && tags.length && e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === 0) {
      e.preventDefault();
      pending = 0;
      onChange(tags.slice(0, -1), text);
    }
  };

  const scrollSelected = (selectedRow: boolean) => (el: HTMLElement) => {
    if (selectedRow) el.scrollIntoView?.({ block: "nearest" });
  };
</script>

<div class="relative min-w-0 flex-1" data-testid="session-search-box">
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="flex min-h-8 w-full flex-wrap items-center gap-1 rounded-md bg-secondary/60 py-0.5 pr-2 pl-8 text-sm hover:bg-secondary focus-within:bg-secondary focus-within:ring-2 focus-within:ring-ring max-md:min-h-11"
    onmousedown={(e) => {
      if (e.target === e.currentTarget) {
        e.preventDefault();
        inputRef?.focus();
      }
    }}
  >
    <SearchIcon class="pointer-events-none absolute top-2.5 left-2 size-4 text-faint max-md:top-3.5" aria-hidden="true" />
    {#each tags as tag (`${tag.key}=${tag.value}`)}
      <span class="inline-flex max-w-full items-center rounded bg-muted pl-1.5 text-xs max-md:h-8 max-md:pl-2" data-testid="search-tag" data-key={tag.key}>
        <span class="truncate">{tagLabel(tag)}</span>
        <button
          type="button"
          aria-label={t("sidebar.filter.remove", { tag: tagLabel(tag) })}
          class="inline-grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:-my-1.5 max-md:h-11 max-md:w-11"
          onclick={() => {
            onChange(tags.filter((x) => x !== tag), text);
            inputRef?.focus();
          }}
          data-testid="search-tag-remove"
        >
          <XIcon class="size-3" aria-hidden="true" />
        </button>
      </span>
    {/each}
    <input
      type="search"
      bind:this={inputRef}
      value={text}
      role="combobox"
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      aria-autocomplete="list"
      aria-activedescendant={open ? optionId(at) : undefined}
      oninput={(e) => {
        const raw = e.currentTarget.value;
        caret = e.currentTarget.selectionStart ?? raw.length;
        selected = 0;
        closed = undefined;
        const found = absorb(tags, raw, false);
        if (found) move(found.text, found.tags);
        else onChange(tags, raw);
      }}
      onselect={(e) => (caret = e.currentTarget.selectionStart ?? 0)}
      onkeyup={(e) => (caret = e.currentTarget.selectionStart ?? 0)}
      onclick={(e) => (caret = e.currentTarget.selectionStart ?? 0)}
      onfocus={() => (focused = true)}
      onblur={() => {
        focused = false;
        closed = undefined;
        complete();
        onLeave?.();
      }}
      onkeydown={onKeyDown}
      placeholder={tags.length ? undefined : t("sidebar.searchSessions")}
      aria-label={t("sidebar.searchSessionsAria")}
      class="h-7 min-w-16 flex-1 bg-transparent outline-none placeholder:text-muted-foreground max-md:h-11"
      data-testid="session-search"
      data-part="session-search"
    />
  </div>
  {#if open}
    <ul
      id={listId}
      role="listbox"
      aria-label={token!.stage === "name" ? t("sidebar.filter.names") : t("sidebar.filter.values", { key: token!.key })}
      class="absolute top-full right-0 left-0 z-50 mt-1 max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 text-sm shadow-md"
      data-testid="search-suggestions"
    >
      {#each options as o, i (o.id)}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_mouse_events_have_key_events -->
        <li
          id={optionId(i)}
          role="option"
          aria-selected={i === at}
          {@attach scrollSelected(i === at)}
          class="flex cursor-pointer items-baseline gap-2 rounded-md px-2 py-1.5 max-md:min-h-11 max-md:items-center pointer-coarse:min-h-11 pointer-coarse:items-center {i === at ? 'bg-muted' : ''}"
          onmousedown={(e) => e.preventDefault()}
          onmouseenter={() => (selected = i)}
          onclick={() => pick(o)}
          data-testid="search-suggestion"
        >
          <span class="shrink-0">{o.label}</span>
          {#if o.desc}<span class="truncate text-muted-foreground text-xs">{o.desc}</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>
