<script lang="ts">

  interface Props {
    images: string[];
    onRemove?: (index: number) => void;
    partId?: string;
  }

  let { images, onRemove, partId }: Props = $props();
  void [images, onRemove, partId];
</script>

<div data-stub="images"></div>
