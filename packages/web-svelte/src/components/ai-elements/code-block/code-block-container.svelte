<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "@web/lib/utils";

  type Props = Omit<HTMLAttributes<HTMLDivElement>, "style"> & { language: string; style?: string; children?: Snippet };
  let { class: className, language, style, children, ...rest }: Props = $props();
</script>

<div
  class={cn("group relative w-full overflow-hidden rounded-md border bg-background text-foreground", className)}
  data-language={language}
  style="contain-intrinsic-size:auto 200px;content-visibility:auto;{style ?? ''}"
  {...rest}
>{@render children?.()}</div>
