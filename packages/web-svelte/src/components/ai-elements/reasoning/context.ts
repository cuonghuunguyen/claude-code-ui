import { context } from "@/lib/context";

export type ReasoningContextValue = {
  readonly isStreaming: boolean;
  readonly isOpen: boolean;
  readonly duration: number | undefined;
  setIsOpen: (open: boolean) => void;
};
export const ReasoningContext = context<ReasoningContextValue>("Reasoning");
/** Throws outside `Reasoning` (React `useReasoning`). */
export const useReasoning = (): ReasoningContextValue => {
  const c = ReasoningContext.get();
  if (!c) throw new Error("Reasoning components must be used within Reasoning");
  return c;
};
