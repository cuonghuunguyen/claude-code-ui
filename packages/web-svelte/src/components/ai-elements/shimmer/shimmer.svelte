<!-- // Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<!-- The sweep is a CSS keyframe (`shimmer-sweep` in index.css). `text` replaces the React string `children`. -->
<script lang="ts">
  import { cn } from "@web/lib/utils";

  type Props = { text: string; as?: string; class?: string; duration?: number; spread?: number };
  let { text, as = "p", class: className, duration = 2, spread = 2 }: Props = $props();
  const REDUCED = "(prefers-reduced-motion: reduce)";
  /** True while the user asks the system for reduced motion (live: it follows a change of the setting). */
  let reduced = $state(typeof window !== "undefined" ? (window.matchMedia?.(REDUCED).matches ?? false) : false);
  $effect(() => {
    const q = window.matchMedia?.(REDUCED);
    if (!q) return;
    const on = () => (reduced = q.matches);
    q.addEventListener?.("change", on);
    return () => q.removeEventListener?.("change", on);
  });
  const dynamicSpread = $derived((text?.length ?? 0) * spread);
</script>

{#if reduced}
  <svelte:element this={as} class={cn("text-muted-foreground", className)}>{text}</svelte:element>
{:else}
  <svelte:element
    this={as}
    class={cn(
      "relative inline-block bg-[length:250%_100%,auto] bg-clip-text text-transparent",
      "[--bg:linear-gradient(90deg,#0000_calc(50%-var(--spread)),var(--color-background),#0000_calc(50%+var(--spread)))] [background-repeat:no-repeat,padding-box]",
      className,
    )}
    style="--spread:{dynamicSpread}px;background-image:var(--bg), linear-gradient(var(--color-muted-foreground), var(--color-muted-foreground));animation:shimmer-sweep {duration}s linear infinite"
  >{text}</svelte:element>
{/if}
