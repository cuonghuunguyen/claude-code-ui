// Collapsible `<details>` sections in Markdown (GH-1052, docs/spec.md "Collapsible sections"): assistant replies and the Markdown preview render
// `<details>`/`<summary>` as a card with a clickable summary row. User messages do not: their raw HTML stays visible text (user-markdown.tsx).
import { ChevronRightIcon, LoaderCircleIcon } from "lucide-react";
import { Children, createContext, isValidElement, use, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { useT } from "./i18n-react.ts";

/** True while the text being streamed has a `<details>` still open: its section shows the streaming hint. */
export const DetailsStreamingContext = createContext(false);

const FENCE = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n {0,3}\1[`~]*[ \t]*(?=\n|$)|(?![\s\S]))/gm;

/** Whether `text` has more `<details>` opening than closing tags, outside code fences and spans. */
export function hasUnclosedDetails(text: string): boolean {
  if (!text.includes("<details")) return false;
  const plain = text.replace(FENCE, "").replace(/`[^`\n]*`/g, "");
  return (plain.match(/<details[\s>]/gi)?.length ?? 0) > (plain.match(/<\/details\s*>/gi)?.length ?? 0);
}

/** The `<summary>` of a `<details>`: the Details card reads its children as the label. */
export function DetailsSummary({ children }: ComponentProps<"summary">) {
  return <>{children}</>;
}

/** The card: border, clickable summary row with a chevron that turns open, closed unless `open` is set. */
export function Details({ children, open, node }: ComponentProps<"details"> & { node?: { children?: { type?: string }[] } }) {
  const t = useT();
  const streaming = use(DetailsStreamingContext);
  const kids = Children.toArray(children);
  const summary = kids.find((k): k is ReactElement<{ children?: ReactNode }> => isValidElement(k) && k.type === DetailsSummary);
  const body = kids.filter((k) => k !== summary);
  // An open `<details>` runs to the end of the text, so its last child is an element: a closed one ends with the whitespace before its closing tag.
  const unfinished = streaming && node?.children?.at(-1)?.type === "element";
  const label = summary?.props.children;
  return (
    <Collapsible defaultOpen={!!open} className="group not-prose my-3 w-full min-w-0 rounded-lg border border-border bg-card text-card-foreground first:mt-0 last:mb-0" data-details>
      <CollapsibleTrigger className="group/row flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm font-medium outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:min-h-11">
        <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform in-data-panel-open:rotate-90 motion-reduce:transition-none" />
        <span className="min-w-0 flex-1 break-words">{Children.count(label) ? label : t("session.details.label")}</span>
        {unfinished && (
          <span className="flex shrink-0 items-center gap-1 text-muted-foreground text-xs" data-details-streaming>
            <LoaderCircleIcon aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
            <span className="sr-only">{t("session.details.streaming")}</span>
          </span>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className={cn("min-w-0 space-y-3 border-t border-border px-3 py-3 text-sm", "[&>*:first-child]:mt-0 [&>*:last-child]:mb-0")}>{body}</CollapsibleContent>
    </Collapsible>
  );
}

export const DETAILS_COMPONENTS = { details: Details, summary: DetailsSummary };
