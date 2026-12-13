<script lang="ts">
  import { t } from "@/lib/runes/i18n.svelte";
  import ConfirmDialog from "./session-actions-confirm-dialog.svelte";

  let { title, onConfirm, onCancel }: { title?: string; onConfirm: () => void; onCancel: () => void } = $props();
</script>

<ConfirmDialog
  open={title !== undefined}
  title={t("sidebar.deleteSession.title")}
  description={t("sidebar.deleteSession.body", { title: title ?? "" })}
  confirm={t("sidebar.delete")}
  destructive
  {onConfirm}
  {onCancel}
  testId="delete"
/>
