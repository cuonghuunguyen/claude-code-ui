<script lang="ts">
  import RollbackMenu from "./rollback-dialog-rollback-menu.svelte";

  let { enabled = true, onRollback, onMention }: { enabled?: boolean; onRollback: () => void; onMention?: () => void } = $props();
</script>

<RollbackMenu {enabled} {onRollback} {onMention}>
  {#snippet child({ props })}
    <div {...props} data-testid="row">row</div>
  {/snippet}
</RollbackMenu>
