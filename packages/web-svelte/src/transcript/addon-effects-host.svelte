<script lang="ts">
  // Test host of addon-effects.svelte.test.ts: the addons and the api as the app provides them, and one target element.
  import type { AddonApi, AddonsState } from "@web/addons.ts";
  import { untrack } from "svelte";
  import { AddonApiContext, AddonsContext } from "@/lib/context";
  import AddonEffects from "./addon-effects.svelte";

  let { state, api }: { state: AddonsState; api: AddonApi } = $props();
  AddonsContext.set({
    get current() {
      return state;
    },
  });
  AddonApiContext.set(untrack(() => api));
</script>

<div data-part="prompt-box">
  <textarea data-testid="input"></textarea>
</div>
<AddonEffects />
