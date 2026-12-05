<!-- // Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { UIMessage } from "ai";
  import type { ComponentProps } from "svelte";
  import Download from "@lucide/svelte/icons/download";
  import { cn } from "@web/lib/utils";
  import { Button } from "../../ui/button";
  import { defaultFormatMessage, messagesToMarkdown } from "./markdown";

  type Props = Omit<ComponentProps<typeof Button>, "onclick"> & { messages: UIMessage[]; filename?: string; formatMessage?: (message: UIMessage, index: number) => string };
  let { messages, filename = "conversation.md", formatMessage = defaultFormatMessage, class: className, children, ...rest }: Props = $props();

  function download() {
    const markdown = messagesToMarkdown(messages, formatMessage);
    const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }
</script>

<Button class={cn("absolute top-4 right-4 rounded-full dark:bg-background dark:hover:bg-muted", className)} onclick={download} size="icon" type="button" variant="outline" {...rest}>
  {#if children}{@render children()}{:else}<Download class="size-4" />{/if}
</Button>
