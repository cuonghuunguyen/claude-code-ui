<script lang="ts">

  interface Props {
    url: string;
    partId?: string;
    onPreview?: () => void;
    class?: string;
  }

  let { url, partId, onPreview, class: className }: Props = $props();
  void [url, partId, onPreview, className];
</script>

<div data-stub="artifact-preview-artifact-link-menu"></div>
