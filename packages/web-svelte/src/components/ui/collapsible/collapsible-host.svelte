<script lang="ts">
  import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./index";

  let { open = false }: { open?: boolean } = $props();
</script>

<Collapsible {open} class="root"><CollapsibleTrigger class="trg">t</CollapsibleTrigger><CollapsibleContent class="panel"><span id="inner">body</span></CollapsibleContent></Collapsible>
