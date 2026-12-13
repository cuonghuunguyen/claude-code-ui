<script lang="ts">
  import type { Snippet } from "svelte";
  import { cn } from "@web/lib/utils";
  import { POPUP, type ActionTarget, type SessionAction } from "@web/session-action.ts";
  import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
  import type { ChildSnippet } from "@/components/ui/_attrs";
  import { keyContextMenu } from "@/lib/runes/context-menu-key.svelte";
  import { picked } from "./session-actions-picked";
  import Items from "./session-actions.svelte";

  /** Right click (or long press) on `children` opens the session menu. `children` is the trigger element: `{#snippet children({ props })}<div {...props}>…</div>{/snippet}`. */
  let { target, onAction, children }: { target: ActionTarget; onAction: (a: SessionAction) => void; children: ChildSnippet } = $props();
  const key = keyContextMenu();
  const { pick, finalFocus } = picked((a) => onAction(a));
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
  <ContextMenuContent positionerClass="z-50" class={cn(POPUP, "max-w-[calc(100vw-2rem)]")} {finalFocus}>
    <Items kind="context" {target} onAction={pick} />
  </ContextMenuContent>
</ContextMenu>
