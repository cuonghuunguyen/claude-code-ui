<script lang="ts" module>
  export type OverflowItem = {
    onSelect: () => void;
    testId?: string;
    command?: string;
  };
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import { untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import { cn } from "@web/lib/utils";
  import { MENU_BUTTON } from "@web/menu-keyboard.ts";
  import { fitTabs } from "@web/overflow-tabs.ts";
  import { ITEM, POPUP } from "@web/session-action.ts";
  import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
  import { containerWidth } from "@/lib/runes/container-width.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { keyboardOpen } from "@/lib/runes/menu-keyboard.svelte";

  /**
   * A tab row that shows the tabs that fit and puts the rest in a `…` menu (no horizontal scroll); the selected tab always shows.
   * Generic over string keys. `tab` must put `data-overflow-key={key}` on the tab element (its width is measured).
   */
  interface Props {
    keys: string[];
    selected?: string;
    label: string;
    tab: Snippet<[string]>;
    /** Content of the menu row of a hidden tab. */
    menuLabel: Snippet<[string]>;
    menuItem: (key: string) => OverflowItem;
    class?: string;
    /** The more button's data-testid and its label for a count of hidden tabs (defaults: panes). */
    testId?: string;
    moreLabel?: (count: number) => string;
  }
  let { keys, selected, label, tab, menuLabel, menuItem, class: className, testId = "pane-overflow", moreLabel }: Props = $props();

  let box = $state<HTMLElement | null>(null);
  let list = $state<HTMLElement | null>(null);
  const avail = containerWidth(() => box);
  const widths = new SvelteMap<string, number>();
  let shown = $state.raw<string[]>(untrack(() => keys));
  // The keys of the last layout pass: a key new since then (a pane moved in) shows at once, so the move can focus its tab.
  let seen = $state.raw<string[]>(untrack(() => keys));
  const kb = keyboardOpen();
  const moreText = (n: number) => (moreLabel ?? ((c) => t("app.dock.morePanes", { count: c })))(n);
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((k, i) => k === b[i]);

  // Shown tabs are live keys only: `shown` can hold keys that are gone (a pane closed) until the effect below runs.
  const visible = $derived(keys.filter((k) => shown.includes(k) || !seen.includes(k) || !widths.has(k)));
  const hidden = $derived(keys.filter((k) => !visible.includes(k)));

  // Measures what shows, then decides what shows (assigns only on a change, so it settles).
  $effect(() => {
    void visible;
    const ks = keys;
    list?.querySelectorAll<HTMLElement>("[data-overflow-key]").forEach((n) => {
      const k = n.dataset.overflowKey!;
      if (untrack(() => widths.get(k)) !== n.offsetWidth) widths.set(k, n.offsetWidth);
    });
    const trigger = box?.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
    const more = trigger?.offsetWidth || (coarse ? 44 : 32);
    const gap = (list && Number.parseFloat(getComputedStyle(list).columnGap)) || 4;
    // A tab never measured renders once with all, so every width is known.
    const next = untrack(() =>
      ks.every((k) => widths.has(k))
        ? fitTabs(
            ks.map((k) => widths.get(k)!),
            avail.current,
            gap,
            more,
            selected === undefined ? -1 : ks.indexOf(selected),
          ).map((i) => ks[i]!)
        : ks,
    );
    if (!same(seen, ks)) seen = ks;
    if (!same(shown, next)) shown = next;
  });
</script>

<div bind:this={box} class="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
  <div bind:this={list} role="tablist" aria-label={label} class={cn("flex min-w-0 gap-1", className)}>
    {#each visible as k (k)}
      {@render tab(k)}
    {/each}
  </div>
  {#if hidden.length > 0}
    <!-- TODO(primitive): Menu's onOpenChange has no event; the window event stands in for it (keyboard opens focus the first item). -->
    <Menu onOpenChange={(o) => kb.onOpenChange(o, window.event ?? new Event(""))} onOpenChangeComplete={kb.onOpenChangeComplete}>
      <MenuTrigger aria-label={moreText(hidden.length)} title={moreText(hidden.length)} class={MENU_BUTTON} data-testid={testId} {...kb.trigger}>
        <Ellipsis aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="end" sideOffset={4} positionerClass="z-50" class={POPUP} bind:ref={kb.popup}>
        {#each hidden as k (k)}
          {@const m = menuItem(k)}
          <MenuItem class={cn(ITEM, "pointer-coarse:min-h-11")} onSelect={m.onSelect} data-testid={m.testId} data-command={m.command}>
            {@render menuLabel(k)}
          </MenuItem>
        {/each}
      </MenuContent>
    </Menu>
  {/if}
</div>
