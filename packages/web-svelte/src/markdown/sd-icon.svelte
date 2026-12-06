<!-- Port of React streamdown 2.7 (Apache-2.0, Copyright Vercel, Inc.). Modified: Svelte instead of React. See THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import { ICONS, type IconName } from "./icons";

  /** As React Streamdown's icons: 16x16 unless width/height are given; `size` is passed through as an attribute (React does the same). */
  let { name, size, width = 16, height = 16 }: { name: IconName; size?: number; width?: number; height?: number } = $props();
  const extra = $derived((size === undefined ? {} : { size }) as Record<string, unknown>);
</script>

<svg aria-hidden="true" color="currentColor" {height} stroke-linejoin="round" viewBox="0 0 16 16" {width} {...extra}><path clip-rule="evenodd" d={ICONS[name]} fill="currentColor" fill-rule="evenodd" /></svg>
