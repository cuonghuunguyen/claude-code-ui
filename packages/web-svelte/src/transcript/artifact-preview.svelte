<script lang="ts">

  interface Props {
    partId: string;
    title: string;
    open?: boolean;
    onOpenChange?: (o: boolean) => void;
  }

  let { partId, title, open, onOpenChange }: Props = $props();
  void [partId, title, open, onOpenChange];
</script>

<div data-stub="artifact-preview"></div>
