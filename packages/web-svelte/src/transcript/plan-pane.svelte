<script lang="ts">
  import type { SessionView } from "@web/store.ts";

  interface Props {
    view: SessionView | undefined;
    /** Main tab: "Plan · <title>"; dock: "Plan". */
    label: string;
    onGoToRequest: () => void;
    /** The session's subscribe failed: no view will come on its own. */
    failed?: boolean;
  }

  let { view, label, onGoToRequest, failed }: Props = $props();
  void [view, label, onGoToRequest, failed];
</script>

<div data-stub="plan-pane"></div>
