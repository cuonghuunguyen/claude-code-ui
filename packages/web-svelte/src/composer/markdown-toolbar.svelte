<script lang="ts">

  interface Props {
    input: HTMLTextAreaElement | null /* bindable: ref -> $bindable element */;
    disabled?: boolean;
  }

  let { input = $bindable(), disabled }: Props = $props();
  void [input, disabled];
</script>

<div data-stub="markdown-toolbar"></div>
