<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import CheckIcon from "@lucide/svelte/icons/check";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import SearchIcon from "@lucide/svelte/icons/search";
  import { GHOST, SEARCH_FROM, runs } from "@web/toolbar-logic.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxGroup, ComboboxGroupLabel, ComboboxInput, ComboboxItem, ComboboxItemIndicator, ComboboxList, ComboboxTrigger } from "@/components/ui/combobox";
  import Chooser from "./toolbar-chooser.svelte";
  import { focusHandler } from "@/components/ui/_attrs";
  import type { ChooserItem } from "./toolbar.types.ts";

  /** Model chooser (GH-680): the Chooser's trigger and rows, plus a search field in the popup over the model name, id and provider. Below SEARCH_FROM items it is a plain Chooser (no field to find a model among a few). */
  interface Props {
    label: string;
    value: string;
    items: ChooserItem<string>[];
    onChange: (v: string) => void;
    testId: string;
    class?: string;
    disabled?: boolean;
    /** GH-679: below the list, pinned outside the scroll area, also while the search finds nothing; gets a function that closes the popup. */
    footer?: Snippet<[() => void]>;
    /** `/models` (GH-1310): each new number opens the popup. */
    openSeq?: number;
    /** Where the focus goes when a popup a slash command opened closes (default: its trigger). */
    returnFocus?: () => HTMLElement | null;
  }

  let { label, value, items, onChange, testId, class: className = "", disabled = false, footer, openSeq, returnFocus }: Props = $props();
  let open = $state(false);
  // The text of the search field (bits-ui does not filter: the matching rows are rendered here).
  let search = $state("");
  const current = $derived(items.find((i) => i.value === value));
  const visible = $derived(current?.label ?? value);
  const matches = (i: ChooserItem<string>, q: string) => {
    const n = q.trim().toLowerCase();
    return !n || [i.label, i.value, i.group ?? ""].some((x) => x.toLowerCase().includes(n));
  };
  const groups = $derived(runs(items.filter((i) => matches(i, search))));
  const empty = $derived(groups.length === 0);
  const close = () => setOpen(false);
  // Only a request that arrives after this mounted opens it: a chooser that mounts again (model change, layout switch) must not open by itself.
  let seen = untrack(() => openSeq);
  let byCommand = false;
  $effect(() => {
    if (openSeq !== undefined && openSeq !== seen) untrack(() => ((seen = openSeq), (byCommand = true), (open = !disabled)));
  });
  const closeFocus = focusHandler(() => (byCommand ? returnFocus?.() : true));
  const setOpen = (o: boolean) => {
    open = o;
    // The field starts empty on each open.
    if (!o) search = "";
  };
</script>

{#if items.length < SEARCH_FROM}
  <Chooser {label} {value} {items} {onChange} {testId} class={className} {disabled} {footer} {openSeq} {returnFocus} />
{:else}
  <Combobox {open} onOpenChange={setOpen} bind:value={() => value, () => {}} {disabled} inputValue={search} onValueChange={(v) => v && v !== value && onChange(v)}>
    <ComboboxTrigger aria-expanded={open} aria-label={`${visible}, ${label}`} title={`${label}: ${current?.label ?? value}`} data-testid={testId} onpointerdown={() => (byCommand = false)} class="{GHOST} flex min-w-0 items-center justify-between {className}">
      <span class="truncate">
        {#if current?.trigger}
          <span><span class={current.trigger.shortClass}>{current.trigger.short}</span><span class={current.trigger.longClass}>{current.trigger.long}</span></span>
        {:else}
          {current?.label ?? value}
        {/if}
      </span>
      <ChevronDownIcon aria-hidden="true" class="pointer-events-none size-4 shrink-0 text-muted-foreground" />
    </ComboboxTrigger>
    <ComboboxContent
      onCloseAutoFocus={closeFocus}
      side="top"
      align="start"
      sideOffset={4}
      collisionPadding={16}
      positionerClass="isolate z-50"
      role="presentation"
      class="flex max-h-[min(24rem,var(--available-height))] w-72 max-w-[calc(100vw-16px)] origin-(--transform-origin) flex-col overflow-hidden rounded-2xl border bg-popover p-0.5 text-popover-foreground text-sm shadow-floating outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
    >
      <div class="flex shrink-0 items-center gap-2 border-b px-3">
        <SearchIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
        <ComboboxInput
          type="search"
          autocomplete="off"
          aria-label={t("app.toolbar.modelSearch")}
          placeholder={t("app.toolbar.modelSearch")}
          data-testid="model-search"
          oninput={(e: Event) => (search = (e.currentTarget as HTMLInputElement).value)}
          class="h-9 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:h-8 md:text-sm pointer-coarse:h-11"
        />
      </div>
      {#if empty}
        <ComboboxEmpty class="px-3 py-3 text-muted-foreground empty:hidden">{t("app.toolbar.modelSearchEmpty")}</ComboboxEmpty>
      {/if}
      <!-- The listbox is the list alone: the search field and the pinned footer are not options. -->
      <ComboboxList role="listbox" aria-label={label} class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        {#each groups as [group, run] (`${group ?? ""}:${run[0]!.value}`)}
          <ComboboxGroup class="p-0">
            {#if group !== undefined}<ComboboxGroupLabel data-slot="select-label" class="px-3 py-1 text-xs text-muted-foreground">{group}</ComboboxGroupLabel>{/if}
            {#each run as i (i.value)}
              <ComboboxItem
                value={i.value}
                label={i.label}
                title={i.description}
                class="relative flex h-7 w-full cursor-pointer items-center gap-2 rounded-sm py-0 pr-8 pl-3 font-normal outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-[selected]:font-medium data-[selected]:text-info pointer-coarse:h-11"
              >
                <span class="truncate">{i.label}</span>
                <ComboboxItemIndicator class="pointer-events-none absolute right-2 flex size-4 items-center justify-center">
                  <CheckIcon aria-hidden="true" class="size-4" />
                </ComboboxItemIndicator>
              </ComboboxItem>
            {/each}
          </ComboboxGroup>
        {/each}
      </ComboboxList>
      {#if footer}
        <div data-slot="select-footer" class="shrink-0 border-t bg-popover pt-0.5">{@render footer(close)}</div>
      {/if}
    </ComboboxContent>
  </Combobox>
{/if}
