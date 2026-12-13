<script lang="ts">
  // Name field and "Check out" box; mounted only while open, so each open starts blank.
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  let { from, onCancel, onCreate }: { from: string; onCancel: () => void; onCreate: (name: string, checkout: boolean) => void } = $props();
  let n = $state("");
  let co = $state(true);
  const go = () => n.trim() && onCreate(n.trim(), co);
  const focus = (el: HTMLInputElement) => el.focus();
</script>

<ConfirmDialog open title={t("sidebar.git.newBranchTitle")} description={t("sidebar.git.newBranchText", { from })} confirm={t("sidebar.git.newBranchCreate")} confirmDisabled={!n.trim()} onConfirm={go} {onCancel} testId="git-new-branch">
  {#snippet children()}
    <input
      use:focus
      aria-label={t("sidebar.git.newBranchName")}
      placeholder={t("sidebar.git.newBranchName")}
      bind:value={n}
      onkeydown={(e) => e.key === "Enter" && (e.preventDefault(), go())}
      class="h-9 rounded-md border bg-transparent px-2 text-sm max-md:h-11 focus-visible:outline-2 focus-visible:outline-ring"
      data-testid="git-new-branch-name"
    />
    <label class="flex items-center gap-2 text-sm max-md:min-h-11">
      <input type="checkbox" class="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-ring" bind:checked={co} data-testid="git-new-branch-checkout" />
      {t("sidebar.git.newBranchCheckout")}
    </label>
  {/snippet}
</ConfirmDialog>
