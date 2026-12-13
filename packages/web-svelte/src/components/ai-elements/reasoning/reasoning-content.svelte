<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps, Snippet } from "svelte";
  import { cn } from "@web/lib/utils";
  import { CollapsibleContent } from "../../ui/collapsible";

  /** `text` is the markdown text (React `children: string`; a Svelte child is a snippet). `markdown` draws it (the markdown renderer of the app); without it the text is plain. */
  type Props = Omit<ComponentProps<typeof CollapsibleContent>, "children"> & { text: string; markdown?: Snippet<[string]> };
  let { class: className, text, markdown, ...rest }: Props = $props();
</script>

<CollapsibleContent
  class={cn(
    "mt-4 text-sm",
    "data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-top-2 data-[state=open]:slide-in-from-top-2 text-muted-foreground outline-none data-[state=closed]:animate-out data-[state=open]:animate-in",
    className,
  )}
  {...rest}
>
  {#if markdown}{@render markdown(text)}{:else}<div class="whitespace-pre-wrap">{text}</div>{/if}
</CollapsibleContent>
