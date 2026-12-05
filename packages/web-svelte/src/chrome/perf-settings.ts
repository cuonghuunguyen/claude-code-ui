// Pure helpers of Settings > Performance (React: perf-settings.tsx).
import type { HistSummary, PerfWorst } from "@claude-ui/protocol";
import { t } from "@/lib/runes/i18n.svelte";

export const POLL_MS = 5000;
export const ms = (v?: number) => (v === undefined ? "—" : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : v >= 100 ? `${Math.round(v)} ms` : `${v < 10 ? v.toFixed(1) : Math.round(v)} ms`);
export const mb = (b: number) => `${Math.round(b / 1e6)} MB`;

export type Row = { name: string; s: HistSummary };
export const top = (...maps: Record<string, HistSummary>[]): Row[] =>
  maps
    .flatMap((m) => Object.entries(m).map(([name, s]) => ({ name, s })))
    .filter((r) => r.s.n > 0)
    .sort((a, b) => (b.s.p95 ?? b.s.max ?? 0) - (a.s.p95 ?? a.s.max ?? 0))
    .slice(0, 5);

export const describeEvent = (w: PerfWorst) => {
  switch (w.kind) {
    case "stall":
      return w.spans.length ? t("perf.stallDuring", { names: w.spans.map((s) => s.name).join(", ") }) : t("perf.stall");
    case "child":
      return t(w.thread === "worker" ? "perf.childThread" : "perf.child", { command: `${w.cmd}${w.sub ? ` ${w.sub}` : ""}`, request: w.request });
    case "span":
      return t("perf.span", { name: w.name });
    case "handler":
      return t("perf.request", { name: w.request });
  }
};

export const stamp = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};
