<script lang="ts">
  import type { Snippet } from "svelte";
  import type { QuestionRequest } from "@web/store.ts";

  interface Props {
    part: QuestionRequest;
    onAnswer: (answers: Record<string, string>, choices: Record<string, string[]>) => void;
    onDismiss?: () => void;
    mode?: Snippet;
  }

  let { part, onAnswer, onDismiss, mode }: Props = $props();
  void [part, onAnswer, onDismiss, mode];
</script>

<div data-stub="question"></div>
