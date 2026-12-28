<script lang="ts">
  // Permission panel (replaces the prompt box) and its timeline marker (docs/spec.md "Permission bridge").
  import FileDiffIcon from "@lucide/svelte/icons/file-diff";
  import ListTodoIcon from "@lucide/svelte/icons/list-todo";
  import Maximize2Icon from "@lucide/svelte/icons/maximize-2";
  import PanelsTopLeftIcon from "@lucide/svelte/icons/panels-top-left";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
  import SquareIcon from "@lucide/svelte/icons/square";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { type Snippet, untrack } from "svelte";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import { DOCK, editedInput, inputText, pickedInput, planOf, proposed, ruleLabel, TRAY } from "@web/permission-logic.ts";
  import type { PermissionRequest } from "@web/store.ts";
  import { Button } from "@/components/ui/button";
  import { PlanTabContext, SessionEngineContext, ViewerContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";
  import InputDiff from "@/transcript/tool-card-input-diff.svelte";
  import type { PermissionAnswer } from "./permission.types.ts";

  interface Props {
    part: PermissionRequest;
    onRespond: (a: PermissionAnswer) => void;
    mode?: Snippet;
    /** Stops the turn (Esc). The panel replaces the prompt box, so without it a phone could not (GH-165). */
    onStop?: () => void;
    /** The Focus page (GH-159): a "high" request shows "High tier · always asks" and offers no Always allow; "low" words the rule line as what Always allow saves. Absent: the session's own panel. */
    tier?: "low" | "high";
  }

  let { part, onRespond, mode, onStop, tier }: Props = $props();

  let feedback = $state("");
  let draft = $state<string | undefined>(untrack(() => proposed(part)));
  let editing = $state(false);
  const updatedInput = $derived(draft === undefined ? undefined : editedInput(part, draft));
  // A batch tool's card (GH-1288): one ticked row per item; the answer keeps the ticked items.
  let ticked = $state<boolean[]>(untrack(() => part.batch?.rows.map(() => true) ?? []));
  const picked = $derived(part.batch ? pickedInput(part, ticked) : undefined);
  const none = $derived(!!part.batch && !ticked.some(Boolean));
  const answerInput = $derived(part.batch ? picked : updatedInput);
  const plan = $derived(planOf(part));
  // Absent outside a session tab (the Focus page): no popup button there.
  const openViewer = ViewerContext.get();
  // Absent on the Focus page: no "Open in tab" there.
  const showPlan = PlanTabContext.get();
  const engineRef = SessionEngineContext.get();
  const deny = (e: SubmitEvent) => {
    e.preventDefault();
    onRespond({ decision: "deny", message: feedback.trim() || undefined });
  };
  const always = $derived(part.suggestions.length > 0 && tier !== "high");
  // The session's Engine does the work: an OpenCode session's card names OpenCode (GH-1102).
  const engine = $derived(ENGINE_NAME[engineRef.current]);
  const noLabel = $derived(plan !== undefined ? t("session.permission.noKeepPlanningHint", { engine }) : t("session.permission.noHint", { engine }));
  const focusOnMount = (el: HTMLElement) => el.focus();
</script>

<form onsubmit={deny} class="{DOCK} max-h-[60dvh]" data-testid="permission-panel" data-part="permission-panel" aria-label={t("session.permission.label")}>
  <!-- The body scrolls inside the bounded panel; the tray below stays in view (same as the question panel). -->
  <div class="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain p-3">
    <div class="flex items-center gap-2">
      <p class="flex min-w-0 flex-1 items-center gap-2 font-medium">
        {#if plan !== undefined}
          <ListTodoIcon class="size-4 shrink-0 text-muted-foreground" />
        {:else}
          <TriangleAlertIcon class="size-4 shrink-0 text-warning" />
        {/if}
        {plan !== undefined ? t("session.permission.planTitle", { engine }) : t("session.permission.title")}
      </p>
      {#if plan && showPlan}
        <Button type="button" variant="ghost" size="icon-sm" class="shrink-0 pointer-coarse:size-11" aria-label={t("session.permission.openPlanTab")} title={t("session.permission.openTab")} data-testid="plan-open-tab" onclick={() => showPlan()}>
          <PanelsTopLeftIcon aria-hidden="true" class="size-4" />
        </Button>
      {/if}
      {#if plan && openViewer}
        <Button type="button" variant="ghost" size="icon-sm" class="shrink-0 pointer-coarse:size-11" aria-label={t("session.permission.openPlanViewer")} title={t("session.permission.openViewer")} data-testid="plan-open" onclick={(e) => openViewer({ kind: "plan", plan }, e.currentTarget)}>
          <Maximize2Icon aria-hidden="true" class="size-4" />
        </Button>
      {/if}
      {#if onStop}
        <Button type="button" variant="ghost" size="icon-sm" class="shrink-0 pointer-coarse:size-11" aria-label={t("session.permission.stop")} title={t("session.permission.stopEsc")} data-testid="permission-stop" onclick={onStop}>
          <SquareIcon aria-hidden="true" class="size-3 fill-current" />
        </Button>
      {/if}
    </div>
    {#if plan === undefined}
      <p class="text-muted-foreground">{part.title ?? t("session.permission.wantsTool", { engine, tool: part.tool })}</p>
    {/if}
    {#if tier === "high"}
      <p class="flex w-fit items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 text-xs" data-testid="permission-high-tier">
        <ShieldAlertIcon class="size-3.5 shrink-0 text-warning" aria-hidden="true" />
        {t("session.permission.highTier")}
      </p>
    {/if}
    {#if plan !== undefined}
      <div class="max-h-80 overflow-auto rounded-md bg-muted p-3" data-testid="plan">
        <MessageResponse children={plan} />
      </div>
    {:else if part.batch}
      <p class="text-muted-foreground text-xs" data-testid="permission-batch-count">{t("session.permission.batchCount", { ticked: ticked.filter(Boolean).length, total: part.batch.rows.length })}</p>
      <ul class="flex max-h-64 flex-col overflow-y-auto rounded-md border" data-testid="permission-batch">
        {#each part.batch.rows as row, i (i)}
          <li>
            <label class="flex min-h-9 cursor-pointer items-start gap-2 px-2 py-1.5 hover:bg-muted max-md:min-h-11 pointer-coarse:min-h-11">
              <input type="checkbox" class="mt-0.5 size-4 shrink-0 accent-primary" bind:checked={ticked[i]} data-testid="permission-batch-row" />
              <span class="flex min-w-0 flex-col">
                <span class="flex flex-wrap items-center gap-1.5">
                  <span class="font-medium [overflow-wrap:anywhere]">{row.label}</span>
                  {#if row.side}<span class="rounded bg-muted px-1.5 text-xs">{row.side}</span>{/if}
                </span>
                {#if row.detail}<span class="truncate text-muted-foreground text-xs">{row.detail}</span>{/if}
              </span>
            </label>
          </li>
        {/each}
      </ul>
    {:else if part.details}
      <dl class="grid gap-x-3 gap-y-1 rounded-md bg-muted p-2 sm:grid-cols-[auto_1fr]" data-testid="permission-details">
        {#each part.details as d, i (i)}
          <dt class="text-muted-foreground text-xs sm:pt-0.5">{d.label}</dt>
          <dd class="max-h-48 min-w-0 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] max-sm:mb-1">{d.value}</dd>
        {/each}
      </dl>
    {:else if draft === undefined}
      <pre class="max-h-48 overflow-auto rounded-md bg-muted p-2 font-mono text-xs">{inputText(part.input)}</pre>
    {:else}
      <!-- One view of the content at a time (GH-86): the diff, or on "Edit content" the editable text. -->
      {#if editing}
        <textarea
          class="max-h-64 min-h-40 rounded-md border bg-transparent p-2 font-mono text-xs pointer-coarse:text-base"
          aria-label={t("session.permission.proposed")}
          spellcheck={false}
          {@attach focusOnMount}
          value={draft}
          oninput={(e) => (draft = e.currentTarget.value)}
        ></textarea>
      {:else}
        <div class="max-h-64 overflow-auto">
          <InputDiff tool={part.tool} input={updatedInput ?? part.input} />
        </div>
      {/if}
      {#if !part.noEdit}
        <Button type="button" variant="ghost" size="sm" class="self-end max-md:h-11 pointer-coarse:h-11" aria-pressed={editing} onclick={() => (editing = !editing)}>
          {#if editing}<FileDiffIcon />{:else}<PencilIcon />{/if}
          {editing ? t("session.permission.showDiff") : t("session.permission.editContent")}
        </Button>
      {/if}
    {/if}
    <!-- Like Claude Code: "Allow always" applies every SDK suggestion (e.g. the Bash rule plus its directory). -->
    {#if plan === undefined && always}
      <p class="text-muted-foreground text-xs" data-testid="permission-rules">
        {tier ? t("session.permission.alwaysSaves") : t("session.permission.alwaysRule")} <code class="font-mono">{part.suggestions.map((s) => ruleLabel(s, t)).join(", ")}</code>
      </p>
    {/if}
    <input class="min-w-0 rounded-md border bg-transparent px-2 py-1.5 pointer-coarse:text-base" placeholder={noLabel} aria-label={noLabel} bind:value={feedback} />
  </div>
  <div class={TRAY}>
    <!-- Changing the mode does not answer the request (GH-145). -->
    {#if mode}<span class="mr-auto min-w-0">{@render mode()}</span>{/if}
    <!-- One group: on a narrow tray the answer buttons wrap together, below the picker. -->
    <div class="ml-auto flex flex-wrap justify-end gap-2">
      <Button type="submit" variant="ghost" class="max-md:h-11 pointer-coarse:h-11">
        {plan !== undefined ? t("session.permission.keepPlanning") : t("session.permission.deny")}
      </Button>
      {#if always}
        <Button type="button" variant="outline" class="max-md:h-11 pointer-coarse:h-11" disabled={none} onclick={() => onRespond({ decision: "allow_always", updatedInput: answerInput })}>
          {plan !== undefined ? t("session.permission.autoAccept") : t("session.permission.allowAlways")}
        </Button>
      {/if}
      <Button type="button" class="max-md:h-11 pointer-coarse:h-11" disabled={none} onclick={() => onRespond({ decision: "allow", updatedInput: answerInput })}>
        {plan !== undefined ? t("session.permission.manualApprove") : t("session.permission.allowOnce")}
      </Button>
    </div>
  </div>
</form>
