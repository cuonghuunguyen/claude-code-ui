<script lang="ts">
  import type { Attrs } from "./_attrs";
  /** Renders nothing: hands a bits-ui trigger's `child` props to an element rendered elsewhere (lazy-menu.svelte.ts). */
  let { props, set }: { props: Attrs; set: (p: Attrs) => void } = $props();
  $effect.pre(() => set(props));
</script>
