import { context } from "@/lib/context";

export type MessageBranchContextType = {
  readonly currentBranch: number;
  readonly totalBranches: number;
  goToPrevious: () => void;
  goToNext: () => void;
  /** Called by `MessageBranchContent` with the number of branches it shows. */
  setTotal: (total: number) => void;
};
export const MessageBranchContext = context<MessageBranchContextType>("MessageBranch");
export const useMessageBranch = (): MessageBranchContextType => {
  const c = MessageBranchContext.get();
  if (!c) throw new Error("MessageBranch components must be used within MessageBranch");
  return c;
};
