// The collapsed "Advanced (n)" block at the end of a Settings section (GH-1078): rarely changed rows stay out of the way until opened.
import { useId, useState, type ReactNode } from "react";
import { ChevronRightIcon } from "lucide-react";
import { useT } from "./i18n-react.ts";

/** A disclosure button (aria-expanded) over `count` rows; collapsed on every mount. */
export function AdvancedBlock({ id, count, children }: { id: string; count: number; children: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const panel = useId();
  if (!count) return null;
  return (
    <div className="flex flex-col border-t" data-testid={`settings-${id}-advanced`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((o) => !o)}
        className="flex h-8 cursor-pointer items-center gap-1 self-start rounded-md pr-2 text-muted-foreground text-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
        data-testid={`settings-${id}-advanced-toggle`}
      >
        <ChevronRightIcon aria-hidden className={`size-4 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`} />
        {t("settings.advanced", { n: String(count) })}
      </button>
      <div id={panel} hidden={!open} className="flex flex-col">
        {children}
      </div>
    </div>
  );
}
