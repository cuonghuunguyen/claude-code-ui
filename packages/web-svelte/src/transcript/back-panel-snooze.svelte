<script lang="ts">
  import type { BackMark } from "@claude-ui/protocol";

  interface Props {
    mark: BackMark;
    busy?: boolean;
    apply: (ms: number) => void;
    class?: string;
  }

  let { mark, busy, apply, class: className }: Props = $props();
  void [mark, busy, apply, className];
</script>

<div data-stub="back-panel-snooze"></div>
