<script lang="ts">
  /** The addon file image of a slot: same-origin URL, decorative. */
  let { url, class: className }: { url: string; class: string } = $props();
</script>

<img src={url} alt="" aria-hidden="true" draggable={false} class={`object-contain ${className}`} />
