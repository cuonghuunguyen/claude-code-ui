<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import { SelectValue } from "../../ui/select";

  let props: ComponentProps<typeof SelectValue> = $props();
</script>

<SelectValue {...props} />
