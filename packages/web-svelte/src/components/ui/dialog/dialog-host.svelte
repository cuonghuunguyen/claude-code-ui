<script lang="ts">
  import { Dialog, DialogContent, DialogTitle } from "./index";

  let { open = false }: { open?: boolean } = $props();
</script>

<Dialog {open}>
  <DialogContent class="popup" backdropClass="fixed inset-0 backdrop"><DialogTitle class="ttl">Title</DialogTitle></DialogContent>
</Dialog>
