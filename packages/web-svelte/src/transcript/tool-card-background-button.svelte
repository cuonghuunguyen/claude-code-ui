<script lang="ts">

  interface Props {
    pending: boolean;
    onClick: () => void;
  }

  let { pending, onClick }: Props = $props();
  void [pending, onClick];
</script>

<div data-stub="tool-card-background-button"></div>
