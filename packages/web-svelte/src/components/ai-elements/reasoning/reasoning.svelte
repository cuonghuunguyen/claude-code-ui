<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import { untrack, type ComponentProps, type Snippet } from "svelte";
  import { cn } from "@web/lib/utils";
  import { Collapsible } from "../../ui/collapsible";
  import { ReasoningContext } from "./context";

  const AUTO_CLOSE_DELAY = 1000;
  const MS_IN_S = 1000;

  type Props = Omit<ComponentProps<typeof Collapsible>, "open" | "onOpenChange" | "children"> & {
    isStreaming?: boolean;
    /** Controlled when given (undefined = uncontrolled, starting from `defaultOpen ?? isStreaming`). */
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    duration?: number;
    children?: Snippet;
  };
  let { class: className, isStreaming = false, open, defaultOpen, onOpenChange, duration: durationProp, children, ...rest }: Props = $props();

  // Track if defaultOpen was explicitly set to false (to prevent auto-open)
  const isExplicitlyClosed = untrack(() => defaultOpen === false);
  let innerOpen = $state(untrack(() => defaultOpen ?? isStreaming));
  let innerDuration = $state<number | undefined>(undefined);
  const isOpen = $derived(open !== undefined ? open : innerOpen);
  const duration = $derived(durationProp !== undefined ? durationProp : innerDuration);

  function setIsOpen(next: boolean) {
    if (next === isOpen) return;
    if (open === undefined) innerOpen = next;
    onOpenChange?.(next);
  }

  let hasEverStreamed = untrack(() => isStreaming);
  let hasAutoClosed = $state(false);
  let startTime: number | null = null;

  // Track when streaming starts and compute duration
  $effect(() => {
    if (isStreaming) {
      hasEverStreamed = true;
      if (startTime === null) startTime = Date.now();
    } else if (startTime !== null) {
      innerDuration = Math.ceil((Date.now() - startTime) / MS_IN_S);
      startTime = null;
    }
  });

  // Auto-open when streaming starts (unless explicitly closed)
  $effect(() => {
    if (isStreaming && !isOpen && !isExplicitlyClosed) setIsOpen(true);
  });

  // Auto-close when streaming ends (once only, and only if it ever streamed).
  // claude-ui: only a block that auto-opened auto-closes; one the user opened stays open (also after it ended closed).
  $effect(() => {
    if (isExplicitlyClosed || !hasEverStreamed || isStreaming || hasAutoClosed) return;
    if (!isOpen) {
      hasAutoClosed = true;
      return;
    }
    const timer = setTimeout(() => {
      setIsOpen(false);
      hasAutoClosed = true;
    }, AUTO_CLOSE_DELAY);
    return () => clearTimeout(timer);
  });

  ReasoningContext.set({
    get isStreaming() {
      return isStreaming;
    },
    get isOpen() {
      return isOpen;
    },
    get duration() {
      return duration;
    },
    setIsOpen,
  });
</script>

<Collapsible class={cn("not-prose mb-4", className)} open={isOpen} onOpenChange={setIsOpen} {...rest}>
  {@render children?.()}
</Collapsible>
