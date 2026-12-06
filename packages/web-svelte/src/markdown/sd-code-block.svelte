<!-- Port of React streamdown 2.7 (Apache-2.0, Copyright Vercel, Inc.). Modified: Svelte instead of React. See THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  // React Streamdown `CodeBlock` (container, header, actions, body): plain lines at once, shiki tokens once the code plugin answers.
  import type { HighlightResult } from "@streamdown/code";
  import SdCopyButton from "./sd-copy-button.svelte";
  import SdIcon from "./sd-icon.svelte";
  import { downloadName, MarkdownRenderContext, saveFile, SD_TEXT } from "./context";
  import { EXTENSIONS } from "./extensions";
  import { ACTION_BTN, ACTIONS, ACTIONS_POS, BLOCK, BLOCK_HEADER, BLOCK_LANG, CODE_BODY, CODE_PRE, LINE, LINE_NUMBERED, LINES_COUNTER, TOKEN, TOKEN_BG } from "./elements";
  import { cn } from "@web/lib/utils";

  type Props = { code: string; language: string; /** The fence's `language-x` class (React passes it to the body and the pre). */ class?: string; isIncomplete?: boolean; lineNumbers?: boolean; startLine?: number; actions?: boolean; download?: boolean; copy?: boolean };
  let { code, language, class: className, isIncomplete = false, lineNumbers = true, startLine, actions = true, download = true, copy = true }: Props = $props();
  const r = MarkdownRenderContext.get();

  const trimmed = $derived(code.replace(/\n+$/, ""));
  const plain = $derived({ bg: "transparent", fg: "inherit", tokens: trimmed.split("\n").map((content) => [{ content, color: "inherit", bgColor: "transparent", htmlStyle: {}, offset: 0 }]) } as unknown as HighlightResult);
  let result = $state<HighlightResult | undefined>();
  $effect(() => {
    const plugin = r.plugins.code;
    const src = trimmed;
    if (!plugin) return void (result = undefined);
    let live = true;
    const now = plugin.highlight({ code: src, isIncomplete, language: language as never, themes: plugin.getThemes() }, (res) => live && (result = res));
    if (now) result = now;
    return () => void (live = false);
  });
  const shown = $derived(r.plugins.code && result ? result : plain);

  const maxHeight = $derived(r.codeBlockMaxHeight > 0 && Number.isFinite(r.codeBlockMaxHeight) ? `${r.codeBlockMaxHeight}px` : undefined);
  // React Streamdown's DOM keeps the plain result's colours on <pre> (measured: `--sdm-bg: transparent; --sdm-fg: inherit` with shiki tokens inside),
  // so the block shows the body's bg-background, not the theme's #fff.
  const preStyle = "--sdm-bg:transparent;--sdm-fg:inherit";
  function tokenStyle(t: HighlightResult["tokens"][number][number]): { style: string; bg: boolean } {
    const s: string[] = [];
    let bg = !!t.bgColor;
    if (t.color) s.push(`--sdm-c:${t.color}`);
    if (t.bgColor) s.push(`--sdm-tbg:${t.bgColor}`);
    for (const [k, v] of Object.entries(t.htmlStyle ?? {})) {
      if (k === "color") s.push(`--sdm-c:${v}`);
      else if (k === "background-color") (s.push(`--sdm-tbg:${v}`), (bg = true));
      else s.push(`${k}:${v}`);
    }
    return { style: s.join(";"), bg };
  }

  // While streaming with a height cap, the body follows the newest line unless the user scrolled up (React Streamdown `nt`).
  let body = $state<HTMLDivElement>();
  let pinned = true;
  const onScroll = () => body && (pinned = body.scrollHeight - body.scrollTop - body.clientHeight < 8);
  $effect(() => {
    void shown;
    if (!body || !maxHeight || !r.isAnimating || !pinned) return;
    const id = requestAnimationFrame(() => body && pinned && body.scrollTo({ top: body.scrollHeight, behavior: "instant" }));
    return () => cancelAnimationFrame(id);
  });

  const save = () => saveFile(`${downloadName(r.controls, "code", "file")}.${EXTENSIONS[language] ?? "txt"}`, code, "text/plain");
</script>

<div class={BLOCK} data-incomplete={isIncomplete || undefined} data-language={language} data-streamdown="code-block" style="content-visibility:auto;contain-intrinsic-size:auto 200px" dir="ltr">
  <div class={BLOCK_HEADER} data-language={language} data-streamdown="code-block-header"><span class={BLOCK_LANG}>{language}</span></div>
  {#if actions}
    <div class={ACTIONS_POS}>
      <div class={ACTIONS} data-streamdown="code-block-actions">
        {#if download}<button aria-label={SD_TEXT.downloadFile} class={ACTION_BTN} data-streamdown="code-block-download-button" disabled={r.isAnimating} onclick={save} title={SD_TEXT.downloadFile} type="button"><SdIcon name="download" size={14} /></button>{/if}
        {#if copy}<SdCopyButton {code} />{/if}
      </div>
    </div>
  {/if}
  <div bind:this={body} onscroll={onScroll} class={cn(className, maxHeight ? "overflow-y-auto" : null, CODE_BODY)} data-language={language} data-streamdown="code-block-body" style:max-height={maxHeight}>
    <pre class={cn(className, CODE_PRE)} style={preStyle}><code class={lineNumbers ? LINES_COUNTER : undefined} style:counter-reset={lineNumbers && startLine && startLine > 1 ? `line ${startLine - 1}` : undefined}
        >{#each shown.tokens as line, i (i)}<span class={lineNumbers ? LINE_NUMBERED : LINE}
            >{#if line.length === 0 || (line.length === 1 && line[0].content === "")}{"\n"}{:else}{#each line as t, j (j)}{@const ts = tokenStyle(t)}<span
                  class={cn(TOKEN, ts.bg && TOKEN_BG)}
                  style={ts.style}
                  {...t.htmlAttrs}>{t.content}</span
                >{/each}{/if}</span
          >{/each}</code
      ></pre>
  </div>
</div>
