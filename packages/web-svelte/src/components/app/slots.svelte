<script lang="ts">
  // Theme slots (docs/spec.md "Addon themes and CSS" > Slots): an addon theme may replace the loader, the done icon, the send icon and the Thinking text.
  // Provides SlotsContext (a Ref) and sets `data-slot-<name>` on <html> for every slot in effect.
  import type { Snippet } from "svelte";
  import { phrasesFor } from "@claude-ui/protocol";
  import { enabledAddons } from "@web/addons.ts";
  import { addonThemes } from "@web/themes.ts";
  import { AddonsContext, SlotsContext } from "@/lib/context";
  import { locale } from "@/lib/runes/i18n.svelte";
  import { colorTheme } from "@/lib/runes/theme.svelte";

  const IMAGE_SLOTS = ["loader", "done-icon", "send-icon"] as const;

  /** SlotsProvider. */
  let { children }: { children?: Snippet } = $props();
  const addons = AddonsContext.get();
  const theme = colorTheme();
  const loc = locale();
  const slots = $derived(theme.current.startsWith("addon:") ? addonThemes(enabledAddons(addons.current.addons)).find((t) => t.id === theme.current)?.slots : undefined);
  const phrases = $derived(!!phrasesFor(slots?.phrases, loc.locale));
  SlotsContext.set({
    get current() {
      return slots;
    },
  });
  $effect.pre(() => {
    const on = [...IMAGE_SLOTS.filter((k) => slots?.[k]), ...(phrases ? (["thinking-phrases"] as const) : [])].map((k) => `data-slot-${k}`);
    for (const a of on) document.documentElement.setAttribute(a, "");
    return () => on.forEach((a) => document.documentElement.removeAttribute(a));
  });
</script>

{@render children?.()}
