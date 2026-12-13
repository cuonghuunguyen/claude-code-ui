<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { UIMessage } from "ai";
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "@web/lib/utils";

  let { class: className, from, children, ...rest }: HTMLAttributes<HTMLDivElement> & { from: UIMessage["role"]; children?: Snippet } = $props();
</script>

<div class={cn("group flex w-full max-w-[95%] flex-col gap-2", from === "user" ? "is-user ml-auto justify-end" : "is-assistant", className)} {...rest}>{@render children?.()}</div>
