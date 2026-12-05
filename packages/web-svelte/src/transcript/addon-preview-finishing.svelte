<script lang="ts">
  import { finishing, idle } from "@web/addon-preview-data.ts";
  import Pane from "./addon-preview-pane.svelte";

  /** A turn that ends while the page is open: `data-just-finished` stays 1.2 s on the session area. `run` restarts it (the owner remounts this on a new `run`). */
  let { run }: { run: number } = $props();

  let done = $state(false);
  $effect(() => {
    void run;
    const t = setTimeout(() => (done = true), 700);
    return () => clearTimeout(t);
  });
</script>

<Pane id="preview-finishing" view={done ? idle() : finishing()} state={done ? "idle" : "running"} />
