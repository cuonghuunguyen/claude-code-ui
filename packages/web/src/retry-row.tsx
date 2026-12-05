// The retry line (GH-683): while OpenCode waits to retry a failed model call it takes the place of the Thinking row: why it failed, and a countdown to the next try.
import { ExternalLinkIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useT } from "./i18n-react.ts";
import { retryCountdown, retryTime } from "./retry-countdown.ts";
export { retryCountdown, retryTime } from "./retry-countdown.ts";

/** Re-renders each second while `on`. */
function useSecond(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function RetryRow({ retry, className }: { retry: { attempt: number; message: string; next?: number; action?: { label: string; link: string; title?: string } }; className?: string }) {
  const tr = useT();
  const left = retryCountdown(retry.next, useSecond(retry.next !== undefined));
  const countdown = left === "now" ? tr("app.timeline.retryNow", { attempt: retry.attempt }) : tr("app.timeline.retryIn", { time: retryTime(left.seconds), attempt: retry.attempt });
  return (
    // A screen reader hears each attempt once (the sr-only text); the ticking line is for the eyes.
    <div role="status" data-testid="retry-status" className={`space-y-0.5 ${className ?? ""}`}>
      <span className="sr-only">{tr("app.timeline.retrySr", { attempt: retry.attempt, message: retry.message })}</span>
      <div aria-hidden="true" className="flex items-start gap-1.5 text-warning text-xs">
        <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
        <span data-testid="retry-reason" title={retry.message} className="line-clamp-3 min-w-0 [overflow-wrap:anywhere]">
          {retry.message}
        </span>
      </div>
      <div aria-hidden="true" data-testid="retry-countdown" className="pl-5 text-muted-foreground text-xs tabular-nums">
        {countdown}
      </div>
      {retry.action && (
        <div className="pl-5">
          <a
            href={retry.action.link}
            target="_blank"
            rel="noopener noreferrer"
            title={retry.action.title}
            aria-label={tr("app.timeline.retryAction", { label: upperFirst(retry.action.label) })}
            data-testid="retry-action"
            className="inline-flex min-h-11 items-center gap-1 text-info text-xs underline underline-offset-2 hover:no-underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
          >
            {upperFirst(retry.action.label)}
            <ExternalLinkIcon aria-hidden="true" className="size-3" />
          </a>
        </div>
      )}
    </div>
  );
}
