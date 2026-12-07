import type { ReactNode } from "react";
import type { DashboardStats } from "@/types";

const CARD_CLASS = "bg-surface border border-border rounded-2xl p-6 shadow-card";

// One complete class string per trend state — never a base plus an override
// for the same property (ui-registry: Variant Class Standard). 4px radius,
// not a pill: ui-rules.md → Badges.
const TREND_UP_CLASS =
  "rounded-sm bg-success-lightest px-2 py-0.5 text-xs font-medium text-success-darker";
const TREND_FLAT_CLASS =
  "rounded-sm bg-surface-secondary px-2 py-0.5 text-xs font-medium text-text-secondary";

/** Pinned to en-US so the server render and hydration format identically. */
function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}

/**
 * The chip's text carries the sign, so colour is never the only signal. Colour
 * and text both come from the rounded value: +0.4 reads "0%" and must not be
 * green. Halves round away from zero, so -2.5 and +2.5 read "-3%" and "+3%"
 * (Math.round alone gives -2 for -2.5). `+ 0` turns -0 into 0.
 */
function TrendLine({ pct }: { pct: number }) {
  const rounded = Math.sign(pct) * Math.round(Math.abs(pct)) + 0;
  return (
    <dd className="mt-3 flex items-center gap-2">
      <span className={rounded > 0 ? TREND_UP_CLASS : TREND_FLAT_CLASS}>
        {rounded > 0 ? `+${rounded}%` : `${rounded}%`}
      </span>
      <span className="text-xs text-text-muted">vs last week</span>
    </dd>
  );
}

function Subtitle({ text }: { text: string }) {
  return <dd className="mt-3 text-xs text-text-muted">{text}</dd>;
}

function StatCard({
  label,
  value,
  footer,
}: {
  label: string;
  value: string;
  footer: ReactNode;
}) {
  return (
    <div className={CARD_CLASS}>
      <dt className="text-sm font-medium text-text-secondary">{label}</dt>
      <dd className="mt-2 text-3xl font-semibold text-text-primary">{value}</dd>
      {footer}
    </div>
  );
}

/**
 * The dashboard's four headline numbers. Presentational: the page reads them.
 *
 * `null` means the user's jobs could not be read. Every card then shows a dash
 * with no chip, and a notice says so — never zeros, which would read as a real
 * empty account.
 */
export function StatsBar({ stats }: { stats: DashboardStats | null }) {
  const failed = stats === null;
  const avg =
    stats === null || stats.avgMatchRate === null
      ? "—"
      : `${Math.round(stats.avgMatchRate)}%`;
  const count = (n: number | undefined) =>
    n === undefined ? "—" : formatCount(n);
  const totalTrend = stats?.totalJobsTrendPct ?? null;
  const avgTrend = stats?.avgMatchTrendPoints ?? null;

  return (
    <section aria-labelledby="dashboard-stats-heading">
      <h2 id="dashboard-stats-heading" className="sr-only">
        Stats
      </h2>
      {failed ? (
        <p className="mb-2 text-right text-xs font-medium text-text-muted">
          Stats unavailable
        </p>
      ) : null}
      <dl className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total Jobs Found"
          value={count(stats?.totalJobs)}
          footer={
            totalTrend === null ? (
              <Subtitle text="All time" />
            ) : (
              <TrendLine pct={totalTrend} />
            )
          }
        />
        <StatCard
          label="Avg. Match Rate"
          value={avg}
          footer={
            avgTrend === null ? (
              <Subtitle text="Across scored jobs" />
            ) : (
              <TrendLine pct={avgTrend} />
            )
          }
        />
        <StatCard
          label="Companies Researched"
          value={count(stats?.companiesResearched)}
          footer={<Subtitle text="Total researched" />}
        />
        <StatCard
          label="Jobs This Week"
          value={count(stats?.jobsThisWeek)}
          footer={<Subtitle text="Last 7 days" />}
        />
      </dl>
    </section>
  );
}
