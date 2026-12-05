<script lang="ts">

  interface Props {
    text: string;
  }

  let { text }: Props = $props();
  void [text];
</script>

<div data-stub="quote-button-quote-action"></div>
