<script lang="ts">
  // Test-only (toast.svelte.test.ts): a toast and a stale-version toast stacked in the ToastRegion.
  import StaleToast from "@/chrome/stale-toast.svelte";
  import Toast from "./toast.svelte";
  import ToastRegion from "./toast-region.svelte";

  let { onClose }: { onClose: () => void } = $props();
</script>

<ToastRegion>
  <Toast message="first" {onClose} />
  <StaleToast note="n" onDismiss={() => {}} />
</ToastRegion>
