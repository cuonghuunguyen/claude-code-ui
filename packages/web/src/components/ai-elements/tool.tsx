"use client";
// Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md.

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { DoneMark, LoaderMark } from "@/slots";
import type { DynamicToolUIPart, ToolUIPart } from "ai";
import {
  CheckIcon,
  ChevronDownIcon,
  LoaderCircleIcon,
  ShieldAlertIcon,
  XCircleIcon,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { isValidElement } from "react";

import { CodeBlock } from "./code-block";
import { t as tr } from "../../i18n.ts";
import { useT } from "../../i18n-react.ts";

export type ToolProps = ComponentProps<typeof Collapsible>;

export const Tool = ({ className, ...props }: ToolProps) => (
  <Collapsible className={cn("group not-prose w-full", className)} {...props} />
);

export type ToolPart = ToolUIPart | DynamicToolUIPart;

export type ToolHeaderProps = {
  title?: string;
  /** One-line summary of the input, shown after the tool name; a string is truncated at the end. */
  summary?: ReactNode;
  /** Shown before the status, e.g. diff stats. */
  meta?: ReactNode;
  /** Native tooltip of the whole row, e.g. the full file path. */
  tooltip?: string;
  /** Shown instead of the state's own label, e.g. "Stopped" on output-denied. */
  statusLabel?: string;
  className?: string;
} & (
  | { type: ToolUIPart["type"]; state: ToolUIPart["state"]; toolName?: never }
  | {
      type: DynamicToolUIPart["type"];
      state: DynamicToolUIPart["state"];
      toolName: string;
    }
);

const statusLabel = (state: ToolPart["state"]) => tr(`session.ai.status.${state}`);

// Icon-only while in progress or done; outcomes that need attention also show their label.
const statusIcons: Record<ToolPart["state"], ReactNode> = {
  "approval-requested": <ShieldAlertIcon className="size-4 text-warning" />,
  "approval-responded": <CheckIcon className="size-4 text-muted-foreground" />,
  "input-available": <LoaderMark><LoaderCircleIcon className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none" /></LoaderMark>,
  "input-streaming": <LoaderMark><LoaderCircleIcon className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none" /></LoaderMark>,
  "output-available": <DoneMark><CheckIcon className="size-4 text-success" /></DoneMark>,
  "output-denied": <XCircleIcon className="size-4 text-warning" />,
  "output-error": <XCircleIcon className="size-4 text-destructive" />,
};
const labelled = new Set<ToolPart["state"]>(["approval-requested", "output-denied", "output-error"]);

export const ToolStatusMark = ({ state, label: given }: { state: ToolPart["state"]; label?: string }) => {
  useT();
  const label = given ?? statusLabel(state);
  return (
  <span className="flex items-center gap-1 text-muted-foreground text-xs" title={label} data-state={state}>
    {statusIcons[state]}
    {labelled.has(state) ? label : <span className="sr-only">{label}</span>}
  </span>
  );
};

/** Row trigger classes: 32px rows like OpenCode, 44px on touch screens. */
export const toolRowClass =
  "group/row flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-md text-left text-sm hover:bg-muted/50 pointer-coarse:min-h-11";

/** Shown on hover, keyboard focus, while open, and always on touch screens (OpenCode chevron on hover). */
export const ToolChevron = () => (
  <ChevronDownIcon
    aria-hidden
    className="size-4 text-muted-foreground opacity-0 transition-[opacity,transform] group-hover/row:opacity-100 group-focus-visible/row:opacity-100 in-data-panel-open:rotate-180 in-data-panel-open:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none"
  />
);

/** Borderless row: tool name, muted summary, meta, status, chevron (OpenCode basic-tool trigger). */
export const ToolHeader = ({
  className,
  title,
  summary,
  meta,
  tooltip,
  statusLabel,
  type,
  state,
  toolName,
  ...props
}: ToolHeaderProps) => {
  const derivedName =
    type === "dynamic-tool" ? toolName : type.split("-").slice(1).join("-");

  return (
    <CollapsibleTrigger
      className={cn(toolRowClass, className)}
      title={tooltip}
      {...props}
    >
      <span className="shrink-0 font-medium">{title ?? derivedName}</span>
      {typeof summary === "string" ? summary && <span className="min-w-0 truncate text-muted-foreground">{summary}</span> : summary}
      <span className="ml-auto flex shrink-0 items-center gap-2">
        {meta}
        <ToolStatusMark state={state} label={statusLabel} />
        <ToolChevron />
      </span>
    </CollapsibleTrigger>
  );
};

export type ToolContentProps = ComponentProps<typeof CollapsibleContent>;

export const ToolContent = ({ className, ...props }: ToolContentProps) => (
  <CollapsibleContent
    className={cn(
      "data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-top-2 data-[state=open]:slide-in-from-top-2 space-y-2 pt-1 text-popover-foreground outline-none data-[state=closed]:animate-out data-[state=open]:animate-in motion-reduce:animate-none",
      className
    )}
    {...props}
  />
);

export type ToolInputProps = ComponentProps<"div"> & {
  input: ToolPart["input"];
};

export const ToolInput = ({ className, input, ...props }: ToolInputProps) => {
  useT();
  return (
  <div className={cn("space-y-2 overflow-hidden", className)} {...props}>
    <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
      {tr("session.ai.parameters")}
    </h4>
    <div className="rounded-md bg-muted/50">
      <CodeBlock code={JSON.stringify(input, null, 2)} language="json" />
    </div>
  </div>
  );
};

export type ToolOutputProps = ComponentProps<"div"> & {
  output: ToolPart["output"];
  errorText: ToolPart["errorText"];
};

export const ToolOutput = ({
  className,
  output,
  errorText,
  ...props
}: ToolOutputProps) => {
  useT();
  if (!(output || errorText)) {
    return null;
  }

  let Output = <div>{output as ReactNode}</div>;

  if (typeof output === "object" && !isValidElement(output)) {
    Output = (
      <CodeBlock code={JSON.stringify(output, null, 2)} language="json" />
    );
  } else if (typeof output === "string") {
    Output = <CodeBlock code={output} language="json" />;
  }

  return (
    <div className={cn("space-y-2", className)} {...props}>
      <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
        {errorText ? tr("session.ai.error") : tr("session.ai.result")}
      </h4>
      <div
        className={cn(
          "overflow-x-auto rounded-md text-xs [&_table]:w-full",
          errorText
            ? "bg-destructive/10 text-destructive"
            : "bg-muted/50 text-foreground"
        )}
      >
        {errorText && <div>{errorText}</div>}
        {Output}
      </div>
    </div>
  );
};
