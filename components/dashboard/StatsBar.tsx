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
 * green. `+ 0` turns Math.round's -0 into 0.
 */
function TrendLine({ pct }: { pct: number }) {
  const rounded = Math.round(pct) + 0;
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
 * The dashboard's four headline numbers. Presentational: the page decides
 * where the numbers come from (sample data until Feature 15).
 */
export function StatsBar({ stats }: { stats: DashboardStats }) {
  const avg =
    stats.avgMatchRate === null ? "—" : `${Math.round(stats.avgMatchRate)}%`;

  return (
    <section aria-labelledby="dashboard-stats-heading">
      <div className="mb-2 flex items-center justify-between">
        <h2 id="dashboard-stats-heading" className="sr-only">
          Stats
        </h2>
        {/* Removed by Feature 15, when these numbers become the user's own. */}
        <p className="ml-auto text-xs font-medium text-text-muted">Sample data</p>
      </div>
      <dl className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total Jobs Found"
          value={formatCount(stats.totalJobs)}
          footer={
            stats.totalJobsTrendPct === null ? (
              <Subtitle text="All time" />
            ) : (
              <TrendLine pct={stats.totalJobsTrendPct} />
            )
          }
        />
        <StatCard
          label="Avg. Match Rate"
          value={avg}
          footer={
            stats.avgMatchTrendPct === null ? (
              <Subtitle text="Across scored jobs" />
            ) : (
              <TrendLine pct={stats.avgMatchTrendPct} />
            )
          }
        />
        <StatCard
          label="Companies Researched"
          value={formatCount(stats.companiesResearched)}
          footer={<Subtitle text="Total researched" />}
        />
        <StatCard
          label="Jobs This Week"
          value={formatCount(stats.jobsThisWeek)}
          footer={<Subtitle text="New this week" />}
        />
      </dl>
    </section>
  );
}
