<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";
  import { ButtonGroupText } from "../../ui/button-group";
  import { useMessageBranch } from "./context";

  let { class: className, ...rest }: Omit<ComponentProps<typeof ButtonGroupText>, "children"> = $props();
  const b = useMessageBranch();
</script>

<ButtonGroupText class={cn("border-none bg-transparent text-muted-foreground shadow-none", className)} {...rest}>
  {t("session.ai.branchPage", { current: b.currentBranch + 1, total: b.totalBranches })}
</ButtonGroupText>
