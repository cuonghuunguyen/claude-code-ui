<script lang="ts">
  import type { ComponentProps } from "svelte";
  import Portal from "./alert-dialog-portal.svelte";
  import Backdrop from "./alert-dialog-backdrop.svelte";
  import Popup from "./alert-dialog-popup.svelte";

  /** Portal + Backdrop + Popup in one (the shape every call site writes). `backdropClass` defaults to the app overlay. */
  type Props = ComponentProps<typeof Popup> & { backdropClass?: string };
  let { backdropClass = "fixed inset-0 z-50 bg-overlay", children, ...rest }: Props = $props();
</script>

<Portal>
  <Backdrop class={backdropClass} />
  <Popup {...rest}>{@render children?.()}</Popup>
</Portal>
