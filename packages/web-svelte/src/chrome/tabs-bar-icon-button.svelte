<script lang="ts">
  import type { Snippet } from "svelte";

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
    ref?: HTMLButtonElement | null /* bindable: ref -> $bindable element */;
  }

  let { label, title, onClick, children, class: className, testId, command, pressed, expanded, controls, disabled, onWarm, ref = $bindable() }: Props = $props();
  void [label, title, onClick, children, className, testId, command, pressed, expanded, controls, disabled, onWarm, ref];
</script>

<div data-stub="tabs-bar-icon-button"></div>
