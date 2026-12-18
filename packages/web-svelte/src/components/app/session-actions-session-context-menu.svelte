<script lang="ts">
  import { cn } from "@web/lib/utils";
  import { POPUP, type ActionTarget, type SessionAction } from "@web/session-action.ts";
  import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
  import TriggerProps from "@/components/ui/trigger-props.svelte";
  import type { ChildSnippet } from "@/components/ui/_attrs";
  import { keyContextMenu } from "@/lib/runes/context-menu-key.svelte";
  import { lazyMenu } from "@/lib/runes/lazy-menu.svelte";
  import { picked } from "./session-actions-picked";
  import Items from "./session-actions.svelte";

  /** Right click, long press or Shift+F10 on `children` opens the session menu; the menu mounts on that first opening, not with the row. `children` is the trigger element: `{#snippet children({ props })}<div {...props}>…</div>{/snippet}`. */
  let { target, onAction, children }: { target: ActionTarget; onAction: (a: SessionAction) => void; children: ChildSnippet } = $props();
  const key = keyContextMenu();
  const { pick, finalFocus } = picked((a) => onAction(a));
  const m = lazyMenu();
  // The key handlers run first (they swallow the browser's follow-up event), then the trigger's own.
  const chain = <E extends Event>(ours: (e: E) => void, theirs: unknown) => (e: E) => {
    ours(e);
    if (!e.defaultPrevented && typeof theirs === "function") theirs(e);
  };
  // Touch and pen: the long press timer starts on pointerdown, so the menu must be mounted by then.
  const touch = (e: PointerEvent) => { if (e.pointerType !== "mouse") m.arm(e); };
  const attrs = $derived(
    m.armed
      ? { ...m.props, onkeydown: chain(key.onkeydown, m.props.onkeydown), oncontextmenu: chain(key.oncontextmenu, m.props.oncontextmenu) }
      : { tabindex: -1, onkeydown: key.onkeydown, oncontextmenu: chain(key.oncontextmenu, m.arm), onpointerdown: touch },
  );
</script>

{@render children({ props: attrs })}
{#if m.armed}
  <ContextMenu>
    <ContextMenuTrigger>
      {#snippet child({ props })}<TriggerProps {props} set={m.set} />{/snippet}
    </ContextMenuTrigger>
    <ContextMenuContent positionerClass="z-50" class={cn(POPUP, "max-w-[calc(100vw-2rem)]")} {finalFocus}>
      <Items kind="context" {target} onAction={pick} />
    </ContextMenuContent>
  </ContextMenu>
{/if}
