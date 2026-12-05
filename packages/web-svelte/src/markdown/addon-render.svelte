<script lang="ts">
  // Addon renderers (GH-516, docs/spec.md "Addon host"): a code fence or a tool result drawn by an addon's frame instead of the built-in view.
  // The frame mounts only while the block is near the viewport (its last height stays as the placeholder), and "Show raw" returns the built-in view.
  import type { Snippet } from "svelte";
  import type { FenceRender, ToolRender } from "@claude-ui/addon-sdk";
  import { rendererFor } from "@web/addons.ts";
  import { AddonsContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { near as nearRune } from "@/lib/runes/near.svelte";
  import AddonFrame, { type AddonHandle } from "./addon-frame.svelte";

  /** `target`: `fence:<lang>` or `tool:<name>`; `raw`: the built-in rendering. */
  let { target, payload, raw }: { target: string; payload: FenceRender | ToolRender; raw: Snippet } = $props();
  const addons = AddonsContext.get();
  const r = $derived(rendererFor(addons.current, target));
  let box = $state<HTMLDivElement>();
  const near = nearRune(() => box);
  let showRaw = $state(false);
  let height = $state(48);
  // Posted when the frame mounts (the handle queues it until the frame's `init`).
  const send = (h: AddonHandle) => h.post({ type: "render", ...payload });
</script>

<!-- The addon went away (disabled, removed) while the block shows: the built-in view. -->
{#if !r}
  {@render raw()}
{:else}
  <div bind:this={box} data-testid="addon-block" data-addon={r.addon.name} class="flex flex-col gap-1">
    <div class="flex justify-end">
      <button type="button" onclick={() => (showRaw = !showRaw)} aria-pressed={showRaw} class="rounded px-1.5 text-muted-foreground text-xs hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11" data-testid="addon-show-raw">
        {showRaw ? t("addons.showAddon", { name: r.addon.name }) : t("addons.showRaw")}
      </button>
    </div>
    {#if showRaw}
      {@render raw()}
    {:else if near.current}
      <AddonFrame handle={send} addon={r.addon} entry={r.entry} role="render" view="" sessionId="" onHeight={(px) => (height = px)} class="w-full rounded-md border" style={`height: ${height}px`} />
    {:else}
      <div style:height={`${height}px`} aria-hidden="true"></div>
    {/if}
  </div>
{/if}
