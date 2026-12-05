<script lang="ts">

  interface Props {
    count: number;
    active: boolean;
    onOpen: () => void;
  }

  let { count, active, onOpen }: Props = $props();
  void [count, active, onOpen];
</script>

<div data-stub="focus-page-focus-row"></div>
