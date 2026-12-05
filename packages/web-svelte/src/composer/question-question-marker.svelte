<script lang="ts">
  import type { QuestionRequest } from "@web/store.ts";

  interface Props {
    part: QuestionRequest;
  }

  let { part }: Props = $props();
  void [part];
</script>

<div data-stub="question-question-marker"></div>
