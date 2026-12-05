<script lang="ts">
  // The `status` snippet (App.tsx 4857-4859): the attention live region text.
  import { useApp } from "./app-context.ts";

  const app = useApp();
</script>

{app.alerts.statusText}
