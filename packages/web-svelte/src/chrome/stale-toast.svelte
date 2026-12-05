<script lang="ts">

  interface Props {
    note: string;
    onDismiss: () => void;
  }

  let { note, onDismiss }: Props = $props();
  void [note, onDismiss];
</script>

<div data-stub="stale-toast"></div>
