<script lang="ts">
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import { cn } from "@web/lib/utils";
  import { displayTitle } from "@web/sessions.ts";
  import { POPUP, type ActionTarget, type SessionAction } from "@web/session-action.ts";
  import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu";
  import TriggerProps from "@/components/ui/trigger-props.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { lazyMenu } from "@/lib/runes/lazy-menu.svelte";
  import { picked } from "./session-actions-picked";
  import Items from "./session-actions.svelte";

  /** `...` button that opens the session menu. Revealed on row hover or focus; always shown on touch screens. The menu mounts on the first opening event, not with the row. */
  let { target, onAction, class: className }: { target: ActionTarget; onAction: (a: SessionAction) => void; class?: string } = $props();
  // The picker keeps its state for the component's life; `onAction` is read on each pick.
  const { pick, finalFocus } = picked((a) => onAction(a));
  const m = lazyMenu();
  // Before the menu exists: the same opening events as a bits-ui menu trigger (pointerdown, Enter / Space / ArrowDown, a click without a pointer).
  const opens = (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") m.arm(e); };
  const attrs = $derived(
    m.armed
      ? m.props
      : { "aria-haspopup": "menu", "aria-expanded": "false", onpointerdown: m.arm, onkeydown: opens, onclick: (e: MouseEvent) => { if (e.detail === 0) m.arm(e); } },
  );
</script>

<button
  type="button"
  {...attrs}
  aria-label={t("sidebar.actionsFor", { name: displayTitle(target.title) })}
  title={t("sidebar.actions")}
  class={cn(
    "grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11 [&_svg]:size-4",
    className,
  )}
  data-testid="session-menu"
>
  <EllipsisIcon aria-hidden="true" />
</button>
{#if m.armed}
  <Menu>
    <MenuTrigger>
      {#snippet child({ props })}<TriggerProps {props} set={m.set} />{/snippet}
    </MenuTrigger>
    <MenuContent align="end" sideOffset={4} positionerClass="z-50" class={cn(POPUP, "max-w-[calc(100vw-2rem)]")} {finalFocus}>
      <Items kind="menu" {target} onAction={pick} />
    </MenuContent>
  </Menu>
{/if}
