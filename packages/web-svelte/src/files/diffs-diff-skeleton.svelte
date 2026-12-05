<script lang="ts">

  interface Props {
    rows: number;
    header?: boolean;
    class?: string;
  }

  let { rows, header, class: className }: Props = $props();
  void [rows, header, className];
</script>

<div data-stub="diffs-diff-skeleton"></div>
