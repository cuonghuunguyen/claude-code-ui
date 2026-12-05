<script lang="ts">
  // The `toasts` snippet (App.tsx 5124-5162): the update and stale notices and the toast. Recommendations, key tips, back reminders and notification cards come with the alerts slice.
  import Toast from "@/components/app/toast.svelte";
  import StaleToast from "@/chrome/stale-toast.svelte";
  import UpdateToast from "@/chrome/update.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
</script>

{#if app.conn.update}
  {#key app.conn.updateShown}
    <UpdateToast update={app.conn.update} request={(m) => app.conn.client!.request(m)} />
  {/key}
{/if}
{#if app.conn.stale && !app.conn.update}
  <StaleToast note={app.conn.stale} onDismiss={() => app.conn.dismissStale()} />
{/if}
{#if app.ui.toast}
  {#key app.ui.toast.key}
    <Toast message={app.ui.toast.message} action={app.ui.toast.action} onClose={() => app.ui.closeToast()} />
  {/key}
{/if}
