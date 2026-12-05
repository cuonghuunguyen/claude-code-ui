# Markdown spike (GH-1153, Foundation F6)

## Decision

**NO-GO for `svelte-streamdown`.** Fallback chosen and built: React Streamdown's remark/rehype pipeline (same plugins, same order, incl. `@streamdown/cjk`) produces hast; a recursive Svelte component draws it with React Streamdown's DOM (tags, classes, `data-streamdown` names, toolbars). Code is in `src/markdown/`.

## Fixture `markdown-kitchen-sink`

h1–h4; bold, italic, strikethrough, inline code, link; CJK `**「强调」**文字`, `**中文强调**。`, `日本語の**「強調」**です`, Korean; nested `ul` (3 levels), nested `ol`; task list; table with left/center/right alignment; blockquote (2 paragraphs); hr; code fences `ts`, `python`, `json`; inline `\( \)` and block `$$` math; mermaid flowchart; `<details open>` and `<details>`; image. Streaming part (`isAnimating`): unclosed `<details>` holding an open ` ```ts ` fence.

## Method

- React page: `MessageResponse` from `packages/web/src/components/ai-elements/message.tsx` inside the app's `Message`/`MessageContent` wrappers, all three lazy plugins preloaded.
- Svelte pages, same wrappers and Tailwind entry: (a) `svelte-streamdown` 5.1.1 with `baseTheme="shadcn"` and Code/Math/Mermaid components; (b) the port (`src/markdown/message-response.svelte`).
- Playwright chromium, viewports 1440 and 390, full-page PNGs; DOM dump of computed font size, line height, weight, margins, padding, colours, borders and box size for each element kind; pixel diff.
- Evidence (git-ignored): `development-docs/GH-1153/evidence-f6/` — `react-{1440,390}.png`, `svelte-raw-{1440,390}.png` (svelte-streamdown), `svelte-port-{1440,390}.png`, `*-mermaid-1440.png`, `diff-{1440,390}.png`, `*-dom.json`.

## Findings: svelte-streamdown vs React

| Area | React Streamdown | svelte-streamdown | Fixable by theme/CSS |
|---|---|---|---|
| CJK emphasis | `**「强调」**文字` bold `「强调」` only; `日本語の**「強調」**です` bold | nested wrong `<strong>` around `「强调」文字，这是中文强调`; literal `**` in the Japanese sentence | No (marked's CommonMark flanking rules; no remark-cjk-friendly equivalent) |
| `<details>` | card (Collapsible) | raw HTML shown as text (`renderHtml` off); no sanitized HTML path | No (needs HTML parsing + sanitizing) |
| Code highlight | shiki (GitHub light/dark tokens, line numbers) | `@tanstack/highlight`, other token colours, no line numbers | No (different highlighter) |
| Mermaid | mermaid 11 SVG | `pele` renderer, other layout and fonts | No (different engine) |
| DOM hooks | `data-streamdown="code-block"` etc. (used by CSS in `tokens.css`, user-code-paint, tests) | `data-streamdown-code="<id>"` | Only by overriding every element with snippets |
| Spacing | `p`/`ul`/`ol` 16 px apart (`space-y-4`), `th` weight 530, cell padding 8 px | 0 px, weight 700, 12 px | Yes |

Two criteria failed (CJK rules, differences not fixable by theme classes) → NO-GO.

## Findings: port vs React

- DOM dump: every element kind identical in font size, line height, weight, margins, padding, colours, borders, width and height; total height 1982 px in both (1440 viewport).
- Pixel diff: identical except (a) the spinner frame of the streaming `<details>` (animation phase), (b) content off-screen at capture time: blocks with `content-visibility:auto` (code blocks) and the mermaid SVG paint in one capture and not the other. Element screenshots of the mermaid block are pixel-equal (`react-mermaid-1440.png`, `svelte-port-mermaid-1440.png`).
- CJK, task list, alignment, KaTeX, shiki tokens, toolbars and `<details>` match.

## Residual differences (known)

- Lucide icons in `<details>`/shell/visualize come from `@lucide/svelte`: class list may differ from `lucide-react` (`lucide-*-icon` alias class).
- Mermaid: re-render while streaming is not throttled like React's (renders each changed chart, newest wins); download menu instance is shared by inline and fullscreen toolbars.
- Footnote `section`: drawn as a plain `section` (React drops back-reference-only items).
- `dir="auto"`, `caret`, `animated`, `linkSafety.onLinkCheck/renderModal`, `translations`, `icons`, `prefix`, `allowedTags`, `literalTagContent`, `urlTransform` props of React Streamdown are not ported (the app does not pass them).
- `<pre>` keeps `--sdm-bg: transparent` as React's DOM does (measured), not the shiki theme background.

## Implementation (`src/markdown/`)

| File | Role |
|---|---|
| `message-response.svelte` | Props of React `MessageResponse` (`children` = text, `class`, `mode`, `isAnimating`, `parseIncompleteMarkdown`, `components`, `remarkPlugins`, `rehypePlugins`, `plugins`, `controls`). Built-in renderers (visualize, addon fences, shell, mermaid placeholder), math placeholder `p`, `<details>` streaming flag, `remend` repair, block split. |
| `markdown-block.svelte` | One block; hast derived from its own text: a delta re-parses the last block only (keyed `{#each}`). |
| `pipeline.ts` | `toHast`, `defaultRemarkPlugins`/`defaultRehypePlugins` (gfm + code meta; raw, sanitize, harden), plugin order of React Streamdown, processor cache. |
| `blocks.ts` | `parseMarkdownIntoBlocks`, `isCodeFenceIncomplete` (port of React Streamdown's). |
| `hast-node.svelte`, `hast.ts`, `elements.ts` | Recursive renderer; `components` overrides (`inlineCode` too); default classes and `data-streamdown` names. |
| `sd-*.svelte`, `icons.ts`, `extensions.ts`, `table-export.ts`, `mermaid-svg.ts` | React Streamdown's code block (shiki, line numbers, copy/download), mermaid block (pan/zoom, fullscreen, SVG/PNG/MMD), table (copy MD/CSV/TSV, download, fullscreen), link safety modal, image. |
| `markdown-plugins.svelte.ts` | `markdownPlugins(text)`: lazy katex/mermaid/shiki through `@web/markdown-plugins` (`markdownNeeds`, `load`); `cjk` static. |
| `markdown-details.svelte`, `details.ts` | `<details>` card, `hasUnclosedDetails`, `DETAILS_COMPONENTS`. |
| `markdown-placeholders.svelte`, `math-placeholder-paragraph.svelte` | Mermaid and math stand-ins while loading. |
| `shell-fence.svelte`, `visualize-fence.svelte`, `visualize-block.svelte`, `visualize.ts` | Custom fences. |
| `addon-render.svelte`, `addon-fence.svelte`, `addon-renderers.ts`, `addon-frame.svelte`, `addon-bands.svelte` | Addon fences and frames. |
| `index.ts` | Public exports. |

Test: `message-response.test.ts` (open fence mid-stream, unclosed `<details>`, math/mermaid placeholders). Run: `npx vitest run --project web-svelte packages/web-svelte/src/markdown`.

## Dependencies

Remove: `svelte-streamdown` (unused after NO-GO).

Add to `packages/web-svelte/package.json` (all already installed at the root, hoisted from `streamdown`/`packages/web`; versions = installed):

| Package | Range |
|---|---|
| `@streamdown/cjk` | `^1.0.4` |
| `@streamdown/code` | `^2.0.0` |
| `@streamdown/math` | `^1.0.3` |
| `@streamdown/mermaid` | `^1.0.3` |
| `katex` | `^0.16.47` |
| `shiki` | `^4.4.3` |
| `mermaid` | `^11.17.2` |
| `remend` | `1.4.0` (exact, as `streamdown`) |
| `marked` | `^18.0.11` (as `streamdown`; root resolves 16.4.2 today) |
| `unified` | `^11.0.5` |
| `remark-parse` | `^11.0.0` |
| `remark-gfm` | `^4.0.1` |
| `remark-rehype` | `^11.1.2` |
| `rehype-raw` | `^7.0.0` |
| `rehype-sanitize` | `^6.0.0` |
| `rehype-harden` | `^1.1.8` |
| `unist-util-visit` | `^5.1.0` |
| `property-information` | `^7.2.0` |
| `hast-util-to-html` | `^9.0.5` |
| `@types/hast` (dev) | `^3.0.5` |

CSS: `src/index.css` must scan the class strings in `src/markdown/*.ts` (`elements.ts`): add `@source "./**/*.ts";` and drop the `svelte-streamdown` `@source`. Without it lists lose numbering/indent and shiki colours disappear.

Licences: `blocks.ts`, `pipeline.ts`, `elements.ts`, `icons.ts`, `extensions.ts`, `table-export.ts`, `mermaid-svg.ts`, `sd-*.svelte` are ports of `streamdown` 2.7 (Apache-2.0, Vercel); THIRD_PARTY_NOTICES.md needs a line for this Svelte port next to the existing streamdown entry.

## How to extend

- New fence language: a component with `FenceProps` (`code`, `isIncomplete`, `language`, `meta`), added to `renderers` in `message-response.svelte` (or passed in `plugins.renderers`).
- Replace an element: `components={{ a: MyLink }}`; the component gets `node` (hast element), `children` (snippet) and the element's attributes (`class` included). `inlineCode` replaces inline code only.
- New default element look: `SIMPLE` in `elements.ts` (keep React Streamdown's classes).
- New remark/rehype plugin: `remarkPlugins`/`rehypePlugins` props (replace the defaults; spread `DEFAULT_REMARK`/`DEFAULT_REHYPE` to keep them). Pass stable arrays: the processor is cached per array pair.
- Upgrading `streamdown`: diff its dist for class or `data-streamdown` changes and mirror them in `elements.ts` and `sd-*.svelte`.
