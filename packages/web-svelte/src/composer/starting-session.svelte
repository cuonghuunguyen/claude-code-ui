<script lang="ts">
  import type { Pending } from "@web/optimistic.ts";

  interface Props {
    cwd: string;
    place?: string;
    pending: Pending[];
  }

  let { cwd, place, pending }: Props = $props();
  void [cwd, place, pending];
</script>

<div data-stub="starting-session"></div>
