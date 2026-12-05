<script lang="ts">
  // The bands of the enabled addons above the prompt box of session `sessionId` (GH-516); each starts at 32 px and takes the height the frame asks for with `ui.ready`.
  import { bandsOf, enabledAddons } from "@web/addons.ts";
  import type { SessionView } from "@web/store.ts";
  import { AddonsContext } from "@/lib/context";
  import { phone } from "@/lib/runes/narrow.svelte";
  import AddonFrame from "./addon-frame.svelte";

  let { sessionId, session }: { sessionId: string; session?: SessionView } = $props();
  const addons = AddonsContext.get();
  const isPhone = phone();
  const BAND_DEFAULT = 32;
  const BAND_MAX = 160;
  /** A band is never thinner than its default (a sane minimum) nor taller than BAND_MAX. */
  const bandHeight = (px: number) => Math.max(BAND_DEFAULT, Math.min(px, BAND_MAX));
  let heights = $state<Record<string, number>>({});
</script>

{#each bandsOf(enabledAddons(addons.current.addons), isPhone.current) as { addon, view } (`${addon.name}:${view.id}`)}
  {@const key = `${addon.name}:${view.id}`}
  <AddonFrame {addon} entry={view.entry} role="band" view={view.id} {sessionId} {session} onHeight={(px) => heights[key] !== bandHeight(px) && (heights[key] = bandHeight(px))} class="w-full shrink-0 rounded-md border" style={`height: ${heights[key] ?? BAND_DEFAULT}px`} />
{/each}
