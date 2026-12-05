<script lang="ts" module>
  import { parseSshCommand, type SshTarget } from "@claude-ui/protocol";

  const FIELD = "h-9 w-full rounded-md bg-secondary/60 px-3 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:text-base";
  const SAMPLE = "ssh user@host -p 22 -i ~/.ssh/key -J jump";

  /** The parsed command, or the parser's reason; nothing typed yet is neither. */
  function preview(command: string): { target: SshTarget } | { reason: string } | undefined {
    if (!command.trim()) return undefined;
    try {
      return { target: parseSshCommand(command) };
    } catch (e) {
      return { reason: (e as Error).message };
    }
  }
</script>

<script lang="ts">
  // "Add SSH host…" of the Open project host list: its own dialog. An `ssh user@host -p N [-i key] [-J jump]` command becomes a Host block in the ssh config (hub: ssh.add).
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { Button } from "@/components/ui/button";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  type Props = {
    /** Resolves with the new host's Side id, or rejects with the daemon's reason (shown in the dialog). */
    onAdd: (command: string) => Promise<string>;
    /** Called after the dialog closed. */
    onAdded?: (side: string) => void;
    /** Where the focus goes when the dialog closed after a successful Add (default: the button, as after Cancel). */
    focusAfterAdd?: () => HTMLElement | null;
  };
  let { onAdd, onAdded, focusAfterAdd }: Props = $props();

  let button = $state<HTMLButtonElement | null>(null);
  let added = false;
  let open = $state(false);
  let command = $state("");
  let busy = $state(false);
  let error = $state<string>();
  const close = () => ((open = false), (command = ""), (error = undefined));
  const onOpen = () => ((added = false), (open = true));
  const p = $derived(preview(command));
  const valid = $derived(!!p && "target" in p);
  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    if (busy || !p || !("target" in p)) return;
    busy = true;
    error = undefined;
    try {
      const side = await onAdd(command.trim());
      added = true;
      close();
      onAdded?.(side);
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  };
  const rows = $derived(p && "target" in p ? ([["alias", p.target.host], ["host", p.target.host], ["user", p.target.user], ["port", p.target.port && String(p.target.port)], ["key", p.target.identity], ["jump", p.target.jump]] as const).filter((r) => r[1]) : []);
  const focus = (node: HTMLElement) => node.focus();
</script>

<div class="px-1.5 pb-2">
  <Button bind:ref={button} type="button" variant="ghost" size="sm" onclick={onOpen} class="max-md:h-11" data-testid="add-ssh-host">
    <PlusIcon class="size-4" aria-hidden="true" />
    {t("sidebar.op.addHost")}
  </Button>
  <ConfigDialog title={t("sidebar.op.addHostTitle")} {open} onClose={close} {busy} testId="add-ssh-host-dialog" finalFocus={() => (added && focusAfterAdd?.()) || button}>
    {#snippet footer()}
      <Button type="submit" form="add-ssh-host-form" size="sm" disabled={busy || !valid} class="max-md:h-11" data-testid="add-ssh-host-submit">
        {busy ? t("sidebar.op.addHostAdding") : t("sidebar.op.addHostSubmit")}
      </Button>
      <Button type="button" variant="ghost" size="sm" disabled={busy} onclick={close} class="max-md:h-11" data-testid="add-ssh-host-cancel">
        {t("sidebar.op.addHostCancel")}
      </Button>
    {/snippet}
    <form id="add-ssh-host-form" onsubmit={submit} class="flex flex-col gap-3" data-testid="add-ssh-host-form">
      <input
        {@attach focus}
        aria-label={t("sidebar.op.addHostCommandAria")}
        autocomplete="off"
        spellcheck={false}
        value={command}
        oninput={(e) => ((command = e.currentTarget.value), (error = undefined))}
        placeholder={SAMPLE}
        class={FIELD}
        data-testid="add-ssh-host-command"
      />
      <p class="text-muted-foreground text-xs">{t("sidebar.op.addHostHint")}</p>
      {#if p && "reason" in p}
        <p class="text-muted-foreground text-sm [overflow-wrap:anywhere]" data-testid="add-ssh-host-invalid">{p.reason}</p>
      {/if}
      {#if rows.length > 0}
        <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm" data-testid="add-ssh-host-preview">
          {#each rows as [k, v] (k)}
            <div class="contents">
              <dt class="text-muted-foreground">{t(`sidebar.op.addHostPreview.${k}`)}</dt>
              <dd class="min-w-0 [overflow-wrap:anywhere]" data-testid={`add-ssh-host-preview-${k}`}>{v}</dd>
            </div>
          {/each}
        </dl>
      {/if}
      {#if error}<Banner kind="error">{error}</Banner>{/if}
    </form>
  </ConfigDialog>
</div>
