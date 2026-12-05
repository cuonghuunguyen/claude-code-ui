<script lang="ts">
  import { t } from "@/lib/runes/i18n.svelte";
  import ConfirmDialog from "./session-actions-confirm-dialog.svelte";

  /** Quick compact of a session with a background task: the new session does not receive the task's reports. */
  let { open, onConfirm, onCancel }: { open: boolean; onConfirm: () => void; onCancel: () => void } = $props();
</script>

<ConfirmDialog {open} title={t("app.quickCompact.confirm.title")} description={t("app.quickCompact.confirm.body")} confirm={t("app.session.quickCompact")} {onConfirm} {onCancel} testId="quick-compact" />
