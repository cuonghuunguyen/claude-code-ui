// The fence renderers of the enabled addons (React useAddonFenceRenderers): the same array while the set of languages stays.
import type { Component } from "svelte";
import { fenceLanguages } from "@web/addons.ts";
import type { Ref } from "@/lib/context";
import type { AddonsState } from "@web/addons.ts";
import AddonFence from "./addon-fence.svelte";
import type { FenceProps, FenceRenderer } from "./context";

let lastKey = "";
let last: FenceRenderer[] = [];
export function addonFenceRenderers(addons: Ref<AddonsState>): FenceRenderer[] {
  const langs = fenceLanguages(addons.current.addons);
  const key = langs.join("\n");
  if (key !== lastKey) ((lastKey = key), (last = langs.length ? [{ language: langs, component: AddonFence as Component<FenceProps> }] : []));
  return last;
}
