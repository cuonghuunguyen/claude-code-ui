<script lang="ts">

  interface Props {
    message: unknown;
  }

  let { message }: Props = $props();
  void [message];
</script>

<div data-stub="raw-part"></div>
