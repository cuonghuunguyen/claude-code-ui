<script lang="ts">

  interface Props {
    list: HTMLDivElement | null /* bindable: ref -> $bindable element */;
    width: number | undefined;
    onResize: (w: number | undefined) => void;
    label?: string;
    testId?: string;
  }

  let { list = $bindable(), width, onResize, label, testId }: Props = $props();
  void [list, width, onResize, label, testId];
</script>

<div data-stub="changes-panel-list-resizer"></div>
