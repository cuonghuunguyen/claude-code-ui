<script lang="ts">
  import BadgeCheckIcon from "@lucide/svelte/icons/badge-check";
  import { t } from "@/lib/runes/i18n.svelte";
</script>

<span title={t("session.pluginsDialog.official")} aria-label={t("session.pluginsDialog.official")} role="img" class="inline-flex text-info">
  <BadgeCheckIcon class="size-3.5" />
</span>
