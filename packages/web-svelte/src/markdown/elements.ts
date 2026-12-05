// Classes and `data-streamdown` names of React `streamdown` 2.7's default components (Apache-2.0, Copyright Vercel, Inc.); see THIRD_PARTY_NOTICES.md.
// The Tailwind `@source` of packages/web-svelte/src/index.css scans this file, so every class here is generated.

/** Elements React Streamdown draws as the same tag with its classes and a `data-streamdown` name. */
export const SIMPLE: Record<string, readonly [cls: string, name: string]> = {
  ol: ["list-inside list-decimal whitespace-normal [li_&]:pl-6", "ordered-list"],
  ul: ["list-inside list-disc whitespace-normal [li_&]:pl-6", "unordered-list"],
  li: ["py-1 [&>p]:inline", "list-item"],
  hr: ["my-6 border-border", "horizontal-rule"],
  h1: ["mt-6 mb-2 font-semibold text-3xl", "heading-1"],
  h2: ["mt-6 mb-2 font-semibold text-2xl", "heading-2"],
  h3: ["mt-6 mb-2 font-semibold text-xl", "heading-3"],
  h4: ["mt-6 mb-2 font-semibold text-lg", "heading-4"],
  h5: ["mt-6 mb-2 font-semibold text-base", "heading-5"],
  h6: ["mt-6 mb-2 font-semibold text-sm", "heading-6"],
  thead: ["bg-muted/80", "table-header"],
  tbody: ["divide-y divide-border", "table-body"],
  tr: ["border-border", "table-row"],
  th: ["whitespace-nowrap px-4 py-2 text-left font-semibold text-sm", "table-header-cell"],
  td: ["px-4 py-2 text-sm", "table-cell"],
  blockquote: ["my-4 border-muted-foreground/30 border-l-4 pl-4 text-muted-foreground italic", "blockquote"],
  sup: ["text-sm", "superscript"],
  sub: ["text-sm", "subscript"],
};
/** `strong` is a span in React Streamdown. */
export const STRONG = "font-semibold";
export const INLINE_CODE = "rounded bg-muted px-1.5 py-0.5 font-mono text-sm";
export const ROOT = "space-y-4 whitespace-normal [&>*:first-child]:mt-0 [&>*:last-child]:mb-0";

export const BLOCK = "relative my-4 flex w-full flex-col gap-2 rounded-xl border border-border bg-sidebar p-2";
export const BLOCK_HEADER = "flex h-8 items-center text-muted-foreground text-xs";
export const BLOCK_LANG = "ml-1 font-mono lowercase";
export const ACTIONS_POS = "pointer-events-none absolute top-2 right-2 z-10 flex items-center";
export const ACTIONS =
  "pointer-events-auto flex shrink-0 items-center gap-2 rounded-md border border-sidebar bg-sidebar/80 px-1.5 py-1 supports-[backdrop-filter]:bg-sidebar/70 supports-[backdrop-filter]:backdrop-blur";
export const ACTION_BTN = "cursor-pointer p-1 text-muted-foreground transition-all hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50";
export const CODE_BODY = "overflow-x-auto rounded-md border border-border bg-background p-4 text-sm";
export const CODE_PRE = "bg-[var(--sdm-bg,inherit)] dark:bg-[var(--shiki-dark-bg,var(--sdm-bg,inherit))]";
export const LINE = "block";
export const LINE_NUMBERED =
  "block before:content-[counter(line)] before:inline-block before:[counter-increment:line] before:w-6 before:mr-4 before:text-[13px] before:text-right before:text-muted-foreground/50 before:font-mono before:select-none";
export const LINES_COUNTER = "[counter-increment:line_0] [counter-reset:line]";
export const TOKEN = "text-[var(--sdm-c,inherit)] dark:text-[var(--shiki-dark,var(--sdm-c,inherit))]";
export const TOKEN_BG = "bg-[var(--sdm-tbg)] dark:bg-[var(--shiki-dark-bg,var(--sdm-tbg))]";
export const MENU = "absolute top-full right-0 z-20 mt-1 min-w-[120px] overflow-hidden rounded-md border border-border bg-background shadow-lg";
export const MENU_ITEM = "w-full px-3 py-2 text-left text-sm transition-colors hover:bg-muted/40";
