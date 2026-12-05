<script lang="ts">
  import { AlertDialog as D } from "bits-ui";
  import { baseAttrs } from "../_attrs";

  /** Base UI `Backdrop`: put `class` like `fixed inset-0 z-50 bg-overlay`. */
  let { class: className, ...rest }: { class?: string; [k: string]: unknown } = $props();
</script>

<D.Overlay {...rest}>
  {#snippet child({ props })}
    {@const attrs = { ...baseAttrs(props, "popup"), class: className }}
    <div {...attrs}></div>
  {/snippet}
</D.Overlay>
