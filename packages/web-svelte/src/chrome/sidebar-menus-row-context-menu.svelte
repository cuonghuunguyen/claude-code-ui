<script lang="ts">
  import { cn } from "@web/lib/utils";
  import { POPUP } from "@web/session-action.ts";
  import type { MenuEntry } from "@web/sidebar-menus.ts";
  import type { ChildSnippet } from "@/components/ui/_attrs";
  import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
  import { keyContextMenu } from "@/lib/runes/context-menu-key.svelte";
  import MenuEntries from "./sidebar-menus-menu-entries.svelte";

  /**
   * Right click, long press or Shift+F10 / the ContextMenu key on `children` (the trigger element) opens the menu of `entries`; computed only while it is open.
   * `children` renders the trigger: `{#snippet children({ props })}<div {...props}>…</div>{/snippet}`.
   */
  let { entries, children, testId }: { entries: () => MenuEntry[]; children: ChildSnippet; testId: string } = $props();
  const key = keyContextMenu();
  // The key handlers run first (they swallow the browser's follow-up event), then the trigger's own.
  const chain = <E extends Event>(ours: (e: E) => void, theirs: unknown) => (e: E) => {
    ours(e);
    if (!e.defaultPrevented && typeof theirs === "function") theirs(e);
  };
</script>

<ContextMenu>
  <ContextMenuTrigger>
    {#snippet child({ props })}
      {@render children({ props: { ...props, onkeydown: chain(key.onkeydown, props.onkeydown), oncontextmenu: chain(key.oncontextmenu, props.oncontextmenu) } })}
    {/snippet}
  </ContextMenuTrigger>
  <ContextMenuContent positionerClass="z-50" class={cn(POPUP, "max-w-[calc(100vw-2rem)]")} data-testid={testId}>
    <MenuEntries kind="context" entries={entries()} />
  </ContextMenuContent>
</ContextMenu>
