<script lang="ts">
  /** The name field's message under its row. */
  let { text, depth }: { text: string; depth: number } = $props();
</script>

<div id="tree-name-msg" role="alert" class="break-words py-0.5 pr-2 text-destructive [overflow-wrap:anywhere]" style:padding-left="{8 + depth * 12 + 20}px" data-testid="tree-name-message">
  {text}
</div>
