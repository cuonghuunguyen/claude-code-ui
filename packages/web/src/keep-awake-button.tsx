import { CoffeeIcon } from "lucide-react";
import { IconButton } from "./tabs-bar.tsx";
import type { KeepAwakeStatus } from "./keep-awake.ts";
import { keepAwakeTitle } from "./keep-awake-title.ts";
import { useT } from "./i18n-react.ts";

export { keepAwakeTitle };

export function KeepAwakeButton({ status, error, onToggle, className, testId }: { status: KeepAwakeStatus; error?: string; onToggle: () => void; className?: string; testId: string }) {
  const t = useT();
  return (
    <IconButton className={className} label={t("awake.label")} title={keepAwakeTitle(status, error)} pressed={status !== "off" && status !== "unsupported"} disabled={status === "unsupported"} onClick={onToggle} testId={testId} command="awake.toggle">
      <CoffeeIcon className={status === "refused" ? "text-warning" : undefined} />
    </IconButton>
  );
}
