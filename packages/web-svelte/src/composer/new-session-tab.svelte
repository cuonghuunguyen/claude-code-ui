<script lang="ts">
  // The new-session tab's card. Hidden, not unmounted, while another tab is active: it keeps its draft, images, model, mode and effort.
  import { CARD } from "@web/app-layout.ts";
  import type { ComponentProps } from "svelte";
  import NewSession from "./new-session-tab-new-session.svelte";

  type Props = { active: boolean } & ComponentProps<typeof NewSession>;
  let { active, inputRef = $bindable(null), ...rest }: Props = $props();
</script>

<!-- React Activity hidden = display:none on the card; the state and the DOM stay. -->
<div class="{CARD} flex-1 items-center justify-center p-4" data-testid="new-session-tab" style:display={active ? undefined : "none"}>
  <NewSession {...rest} bind:inputRef />
</div>
