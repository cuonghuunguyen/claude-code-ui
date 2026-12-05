<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";
  import { CodeBlock } from "../code-block";

  let { class: className, input, ...rest }: HTMLAttributes<HTMLDivElement> & { input: unknown } = $props();
</script>

<div class={cn("space-y-2 overflow-hidden", className)} {...rest}>
  <h4 class="font-medium text-muted-foreground text-xs uppercase tracking-wide">{t("session.ai.parameters")}</h4>
  <div class="rounded-md bg-muted/50">
    <CodeBlock code={JSON.stringify(input, null, 2)} language="json" />
  </div>
</div>
