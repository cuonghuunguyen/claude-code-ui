<script lang="ts">

  interface Props {
    onConfirm: () => void;
    onCancel: () => void;
  }

  let { onConfirm, onCancel }: Props = $props();
  void [onConfirm, onCancel];
</script>

<div data-stub="discussion-lazy-switch-discussion-dialog"></div>
