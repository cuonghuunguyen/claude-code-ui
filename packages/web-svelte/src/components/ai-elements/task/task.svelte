<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import { Collapsible } from "../../ui/collapsible";

  let { defaultOpen = true, class: className, ...rest }: ComponentProps<typeof Collapsible> = $props();
</script>

<Collapsible class={className} {defaultOpen} {...rest} />
