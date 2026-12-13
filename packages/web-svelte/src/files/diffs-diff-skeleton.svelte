<script lang="ts">
  /** Fallback of a diff while its chunk loads: a box of about the diff's size, so the rows below do not jump when it draws. */
  interface Props {
    rows: number;
    header?: boolean;
    class?: string;
  }

  // Row height of the diff view (13px mono on 20px lines, 8px above and below; DIFF_OPTIONS) and its file header.
  const ROW = 20;
  const PAD = 16;
  const HEADER = 36;

  let { rows, header = true, class: className }: Props = $props();
</script>

<div aria-hidden="true" class={className} data-testid="diff-skeleton" style:height="{rows * ROW + PAD + (header ? HEADER : 0)}px"></div>
