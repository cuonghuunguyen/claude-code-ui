<script lang="ts">
  import type { Snippet } from "svelte";
  import { cn } from "@web/lib/utils";
  import { ICON_BUTTON } from "./tabs-bar";

  interface Props {
    label: string;
    /** Pointer enter or focus: the action behind the button may start preparing. */
    onWarm?: () => void;
    /** The tooltip; defaults to `label`. */
    title?: string;
    onClick: (e: MouseEvent) => void;
    children: Snippet;
    class?: string;
    testId?: string;
    /** The app command (shortcuts registry id) the button runs: the guided tour spotlights it by this. */
    command?: string;
    pressed?: boolean;
    expanded?: boolean;
    controls?: string;
    /** Looks and acts disabled but stays focusable (`aria-disabled`); put the reason in `label`. */
    disabled?: boolean;
    ref?: HTMLButtonElement | null;
  }

  let { label, title, onClick, children, class: className, testId, command, pressed, expanded, controls, disabled, onWarm, ref = $bindable() }: Props = $props();
</script>

<button
  bind:this={ref}
  aria-label={label}
  title={title ?? label}
  aria-pressed={pressed}
  aria-expanded={expanded}
  aria-controls={controls}
  aria-disabled={disabled || undefined}
  class={cn(ICON_BUTTON, className)}
  onclick={disabled ? undefined : onClick}
  onpointerenter={onWarm}
  onfocus={onWarm}
  data-testid={testId}
  data-command={command}
>
  {@render children()}
</button>
