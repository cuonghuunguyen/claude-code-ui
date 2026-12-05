<script lang="ts">
  // The theme background (docs/spec.md "Addon themes and CSS" › Background): `<div data-part="backdrop">` fixed behind the app, only while the current addon theme has an image whose file exists for the current mode.
  import { enabledAddons } from "@web/addons.ts";
  import { addonThemes, backgroundOf } from "@web/themes.ts";
  import { AddonsContext } from "@/lib/context";
  import { colorTheme, dark } from "@/lib/runes/theme.svelte";

  const addons = AddonsContext.get();
  const theme = colorTheme();
  const isDark = dark();
  const list = $derived(theme.current.startsWith("addon:") ? addonThemes(enabledAddons(addons.current.addons)) : []);
  const shown = $derived(!!backgroundOf(list.find((t) => t.id === theme.current), isDark.current ? "dark" : "light"));
  // data-backdrop on <html> switches the panels to --panel-alpha (index.css); it is set exactly while the element is there.
  $effect.pre(() => {
    if (!shown) return;
    document.documentElement.setAttribute("data-backdrop", "");
    return () => document.documentElement.removeAttribute("data-backdrop");
  });
</script>

{#if shown}<div data-part="backdrop" aria-hidden="true"></div>{/if}
