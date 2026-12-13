<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import CodeBlockContainer from "./code-block-container.svelte";
  import CodeBlockContent from "./code-block-content.svelte";
  import { CodeBlockContext } from "./code-block-context";
  import type { BundledLanguage } from "./highlight";

  type Props = Omit<HTMLAttributes<HTMLDivElement>, "style"> & { code: string; language: BundledLanguage; showLineNumbers?: boolean; style?: string; children?: Snippet };
  let { code, language, showLineNumbers = false, class: className, children, ...rest }: Props = $props();
  CodeBlockContext.set({
    get code() {
      return code;
    },
  });
</script>

<CodeBlockContainer class={className} {language} {...rest}>
  {@render children?.()}
  <CodeBlockContent {code} {language} {showLineNumbers} />
</CodeBlockContainer>
