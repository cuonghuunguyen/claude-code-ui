<script lang="ts">

  interface Props {
    at: number;
    onCancel: () => void;
  }

  let { at, onCancel }: Props = $props();
  void [at, onCancel];
</script>

<div data-stub="continue-dock"></div>
