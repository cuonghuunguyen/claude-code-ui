<script lang="ts">
  // Question panel (replaces the prompt box) and its timeline marker (docs/spec.md "Questions").
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import CircleIcon from "@lucide/svelte/icons/circle";
  import { type Snippet, untrack } from "svelte";
  import { checkAnswer, isActive, type InputError } from "@claude-ui/protocol";
  import { DOCK, TRAY } from "@web/permission-logic.ts";
  import { answerList, answerText, type Choice, ERROR_KEY, HTML_TYPE, INPUT_MODE, initial, PREVIEW_CONTROLS, STEP } from "@web/question-logic.ts";
  import type { QuestionRequest } from "@web/store.ts";
  import { Button } from "@/components/ui/button";
  import { VisualizeAnswerContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";

  interface Props {
    part: QuestionRequest;
    onAnswer: (answers: Record<string, string>, choices: Record<string, string[]>) => void;
    onDismiss?: () => void;
    mode?: Snippet;
  }

  /** OpenCode question dock: one question per page, option cards, tray Dismiss · Back · Next / Submit. `onDismiss`: Claude Code's Esc (stops the turn). */
  let { part, onAnswer, onDismiss, mode }: Props = $props();

  let choices = $state<Choice[]>(untrack(() => part.questions.map(initial)));
  let pageAt = $state(0);
  let touched = $state<Set<number>>(new Set());
  const answers = $derived(part.questions.map((q, i) => answerText(q, choices[i]!)));
  const byText = $derived(Object.fromEntries(part.questions.map((q, i) => [q.question, answers[i]!])));
  // A question whose `when` fails is not a page and not sent; its answer stays in state.
  const active = $derived(part.questions.map((q) => isActive(q, byText, part.questions)));
  const activeIdx = $derived(part.questions.flatMap((_, i) => (active[i] ? [i] : [])));
  // The page shown: the one asked for while it is active, else the next active one (the first answer may make the first page inactive), else the last active.
  const page = $derived(active[pageAt] ? pageAt : (activeIdx.find((i) => i > pageAt) ?? activeIdx.at(-1) ?? pageAt));
  const problem = (i: number): InputError | undefined => {
    const q = part.questions[i]!;
    // A free text next to options is checked; an option's label is not.
    return q.input && answers[i] && !q.options.some((o) => o.label === answers[i]) ? checkAnswer(q.input, answers[i]!) : undefined;
  };
  const ready = (i: number) => (answers[i] ? !problem(i) : !!part.questions[i]!.optional);
  const set = (i: number, c: Choice) => (choices = choices.map((x, j) => (j === i ? c : x)));
  const touch = (p: number) => (touched = new Set(touched).add(p));
  const next = $derived(activeIdx.find((i) => i > page));
  const prev = $derived(activeIdx.filter((i) => i < page).pop());
  const last = $derived(next === undefined);
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (!ready(page)) return touch(page);
    if (next !== undefined) return (pageAt = next);
    if (!activeIdx.every(ready)) return;
    const sent = activeIdx.filter((i) => answers[i]);
    onAnswer(Object.fromEntries(sent.map((i) => [part.questions[i]!.question, answers[i]!])), Object.fromEntries(sent.map((i) => [part.questions[i]!.question, answerList(part.questions[i]!, choices[i]!)])));
  };
  const q = $derived(part.questions[page]!);
  const c = $derived(choices[page]!);
  const type = $derived(q.multiSelect ? "checkbox" : "radio");
  const typed = $derived(q.input && q.options.length === 0 ? q.input : undefined);
  const bad = $derived(touched.has(page) ? problem(page) : undefined);
  const errorText = $derived(bad ? t(`session.question.error.${ERROR_KEY[bad.code]}`, { limit: String(bad.limit ?? "") }) : "");
  const toggle = (label: string) => set(page, q.multiSelect ? { ...c, chosen: c.chosen.includes(label) ? c.chosen.filter((l) => l !== label) : [...c.chosen, label] } : { chosen: [label] });
  // A visualization in the card may fill the Other text (VisualizeAnswerContext); the user still submits.
  VisualizeAnswerContext.set((text: string) => set(page, q.multiSelect ? { ...c, other: text } : { chosen: [], other: text }));
  const previews = $derived(q.options.filter((o) => o.preview));
  const card = (selected: boolean) => `flex cursor-pointer items-start gap-3 rounded-md border bg-muted py-2 pr-2 pl-2.5 hover:bg-card ${selected ? "ring-2 ring-foreground" : ""}`;
  const minMax = $derived(typed && (typed.type === "number" || typed.type === "integer") ? typed : undefined);
  const lenLimits = $derived(typed && typed.type === "text" ? typed : undefined);
</script>

{#snippet errorP()}
  <p id="{part.id}-err{page}" class="text-destructive text-xs" role="alert">{errorText}</p>
{/snippet}

<form onsubmit={submit} class="{DOCK} max-h-[60dvh]" data-testid="question-panel" data-part="question-panel" aria-label={t("session.question.label")}>
  <!-- The scroller is a div: a fieldset does not scroll reliably everywhere. The tray below stays in view. -->
  <div class="min-h-0 overflow-y-auto overscroll-contain">
    {#key q.question}
      <fieldset class="flex flex-col gap-2 p-3" aria-labelledby="{part.id}-q{page}">
        <p class="flex items-center gap-2 text-muted-foreground text-xs">
          <span class="rounded bg-secondary px-1.5 py-0.5 text-secondary-foreground">{q.header}</span>
          {#if q.optional}<span class="rounded border px-1.5 py-0.5">{t("session.question.optional")}</span>{/if}
          {t("session.question.page", { page: activeIdx.indexOf(page) + 1, total: activeIdx.length })}
        </p>
        <!-- Markdown, so no <legend> (phrasing content only): the fieldset is named by aria-labelledby. -->
        <div id="{part.id}-q{page}" class="font-medium" data-testid="question-text">
          <MessageResponse mode="static" children={q.question} />
        </div>
        {#if previews.length > 0}
          <!-- Above the options, every option's preview side by side so they compare at a glance; the header chooses its option. -->
          <div class="grid gap-2 {previews.length > 1 ? 'grid-cols-2' : ''} {previews.length > 2 ? 'lg:grid-cols-3' : ''}" data-testid="question-previews">
            {#each previews as o (o.label)}
              {@const on = c.chosen.includes(o.label)}
              <div class="flex min-w-0 flex-col overflow-hidden rounded-md border {on ? 'ring-2 ring-foreground' : ''}" data-testid="question-preview">
                <button
                  type="button"
                  class="flex min-h-8 items-center gap-1.5 border-b bg-muted px-2 text-left text-xs hover:bg-card focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
                  aria-pressed={on}
                  onclick={() => toggle(o.label)}
                >
                  {#if on}<CircleCheckIcon class="size-3.5 shrink-0" aria-hidden="true" />{:else}<CircleIcon class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />{/if}
                  <span class="min-w-0 truncate font-medium">{o.label}</span>
                </button>
                <div class="max-h-56 min-w-0 overflow-auto p-2 text-sm">
                  <MessageResponse mode="static" controls={PREVIEW_CONTROLS} children={o.preview} />
                </div>
              </div>
            {/each}
          </div>
        {/if}
        {#if !typed}
          <p class="text-muted-foreground text-xs">{q.multiSelect ? t("session.question.selectMany") : t("session.question.selectOne")}</p>
        {/if}
        {#each q.options as o (o.label)}
          <label class={card(c.chosen.includes(o.label))}>
            <input {type} name={q.question} class="mt-1" checked={c.chosen.includes(o.label)} onchange={() => toggle(o.label)} />
            <span>
              {o.label}
              <span class="block text-muted-foreground text-xs">{o.description}</span>
            </span>
          </label>
        {/each}
        {#if typed}
          <input
            id="{part.id}-in{page}"
            type={HTML_TYPE[typed.type]}
            class="min-w-0 rounded-md border bg-transparent px-2 py-1 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:text-base"
            aria-labelledby="{part.id}-q{page}"
            aria-invalid={!!bad}
            aria-describedby={bad ? `${part.id}-err${page}` : undefined}
            placeholder={typed.placeholder ?? t("session.question.otherPlaceholder")}
            value={c.other ?? ""}
            inputmode={INPUT_MODE[typed.type as keyof typeof INPUT_MODE]}
            step={STEP[typed.type]}
            min={minMax?.minimum}
            max={minMax?.maximum}
            minlength={lenLimits?.minLength}
            maxlength={lenLimits?.maxLength}
            oninput={(e) => set(page, { chosen: [], other: e.currentTarget.value })}
            onblur={() => touch(page)}
          />
          {#if bad}{@render errorP()}{/if}
        {:else}
          <label class={card(c.other !== undefined)}>
            <input
              {type}
              name={q.question}
              class="mt-1"
              checked={c.other !== undefined}
              onchange={() => set(page, q.multiSelect ? { ...c, other: c.other === undefined ? "" : undefined } : { chosen: [], other: c.other ?? "" })}
            />
            <span class="flex min-w-0 flex-1 flex-col gap-1">
              {t("session.question.own")}
              <input
                class="min-w-0 rounded-md border bg-transparent px-2 py-1 pointer-coarse:min-h-11 pointer-coarse:text-base"
                aria-label={t("session.question.otherLabel", { question: q.question })}
                placeholder={t("session.question.otherPlaceholder")}
                value={c.other ?? ""}
                aria-invalid={!!bad}
                aria-describedby={bad ? `${part.id}-err${page}` : undefined}
                onblur={() => touch(page)}
                oninput={
                  // Typing chooses Other; for a single-select question it replaces the chosen option.
                  (e) => set(page, q.multiSelect ? { ...c, other: e.currentTarget.value } : { chosen: [], other: e.currentTarget.value })
                }
              />
            </span>
          </label>
        {/if}
        {#if !typed && bad}{@render errorP()}{/if}
      </fieldset>
    {/key}
  </div>
  <div class={TRAY}>
    {#if mode}<span class="min-w-0">{@render mode()}</span>{/if}
    {#if onDismiss}
      <Button type="button" variant="ghost" class="mr-auto" title={t(part.detached ? "session.question.dismissDetachedHint" : "session.question.dismissHint")} onclick={onDismiss}>
        {t("session.question.dismiss")}
      </Button>
    {/if}
    <div class="ml-auto flex gap-2">
      {#if prev !== undefined}
        <Button type="button" variant="outline" onclick={() => (pageAt = prev)}>{t("session.question.back")}</Button>
      {/if}
      <Button type="submit" variant={last ? "default" : "outline"} class={last ? "bg-send shadow-button-contrast hover:bg-send/80" : undefined} disabled={last ? !activeIdx.every(ready) : !ready(page)}>
        {last ? t("session.question.submit") : t("session.question.next")}
      </Button>
    </div>
  </div>
</form>
