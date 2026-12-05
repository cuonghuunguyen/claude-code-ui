<script lang="ts">

  interface Props {
    answer?: string;
  }

  let { answer }: Props = $props();
  void [answer];
</script>

<div data-stub="discussion-lazy-outcome-row"></div>
