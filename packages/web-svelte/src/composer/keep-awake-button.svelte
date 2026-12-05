<script lang="ts">
  import type { KeepAwakeStatus } from "@web/keep-awake.ts";

  interface Props {
    status: KeepAwakeStatus;
    error?: string;
    onToggle: () => void;
    class?: string;
    testId: string;
  }

  let { status, error, onToggle, class: className, testId }: Props = $props();
  void [status, error, onToggle, className, testId];
</script>

<div data-stub="keep-awake-button"></div>
