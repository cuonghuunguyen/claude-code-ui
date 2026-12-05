<script lang="ts">

  interface Props {
    onQuote: (quote: string) => void;
  }

  let { onQuote }: Props = $props();
  void [onQuote];
</script>

<div data-stub="quote-button"></div>
