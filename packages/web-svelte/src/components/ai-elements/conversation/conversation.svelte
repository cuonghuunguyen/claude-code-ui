<!-- // Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "@web/lib/utils";
  import { createStickToBottom, type Animation, type StickToBottom, type StickToBottomOptions } from "@/lib/stick-to-bottom.svelte";
  import { StickToBottomContext } from "./context";

  type Props = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
    initial?: Animation | boolean;
    resize?: Animation;
    damping?: number;
    stiffness?: number;
    mass?: number;
    targetScrollTop?: StickToBottomOptions["targetScrollTop"];
    /** The stick-to-bottom instance (React `instance` / `contextRef`): pass one in, or bind to read the one created here. */
    instance?: StickToBottom;
    children?: Snippet<[StickToBottom]>;
  };
  let { class: className, initial = "smooth", resize = "smooth", damping, stiffness, mass, targetScrollTop, instance = $bindable(), children, ...rest }: Props = $props();
  const stb = instance ?? createStickToBottom(() => ({ initial, resize, damping, stiffness, mass, targetScrollTop }));
  instance = stb;
  StickToBottomContext.set(stb);
</script>

<div class={cn("relative flex-1 overflow-y-hidden", className)} role="log" {...rest}>
  {@render children?.(stb)}
</div>
