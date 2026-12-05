<script lang="ts">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import CircleHelpIcon from "@lucide/svelte/icons/circle-help";
  import CircleXIcon from "@lucide/svelte/icons/circle-x";
  import type { QuestionRequest } from "@web/store.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    part: QuestionRequest;
  }

  let { part }: Props = $props();
  const state = $derived(!part.settled ? "waiting" : part.answers ? "answered" : "cancelled");
  const label = $derived(
    state === "waiting" ? t("session.question.waiting") : state === "answered" ? part.questions.map((q) => `${q.header}: ${part.answers![q.question] ?? ""}`).join(" · ") : t("session.question.cancelled"),
  );
  const className = $derived(state === "waiting" ? "text-info" : state === "answered" ? "text-success" : "text-muted-foreground");
</script>

<div class="flex min-w-0 items-center gap-2 text-muted-foreground text-xs" data-testid="question-marker" data-settled={part.settled}>
  {#if state === "waiting"}
    <CircleHelpIcon class="size-4 shrink-0 {className}" />
  {:else if state === "answered"}
    <CircleCheckIcon class="size-4 shrink-0 {className}" />
  {:else}
    <CircleXIcon class="size-4 shrink-0 {className}" />
  {/if}
  <span class="shrink-0">{t("session.question.marker")}</span>
  <span class="min-w-0 truncate">{label}</span>
</div>
