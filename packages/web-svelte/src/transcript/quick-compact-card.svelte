<script lang="ts">

  interface Props {
    text: string;
    inPlace?: boolean;
  }

  let { text, inPlace }: Props = $props();
  void [text, inPlace];
</script>

<div data-stub="quick-compact-card"></div>
