<script lang="ts">
  import type { SessionView } from "@web/store.ts";
  import type { Run } from "./agents.types.ts";

  interface Props {
    view: SessionView;
    run: Run;
    onOpen: (id?: string) => void;
  }

  let { view, run, onOpen }: Props = $props();
  void [view, run, onOpen];
</script>

<div data-stub="agents-subagent-bar"></div>
