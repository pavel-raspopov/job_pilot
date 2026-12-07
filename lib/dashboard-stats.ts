import type { DashboardJobRow } from "@/lib/dashboard-jobs";
import type { DashboardStats } from "@/types";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function finiteOrNull(n: number): number | null {
  return Number.isFinite(n) ? n : null;
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (const v of values) sum += v;
  return finiteOrNull(sum / values.length);
}

/**
 * The four headline numbers and both trends, from the user's rows and one
 * clock reading. "7 days ago" is the rolling point `now − 7 days`: a job first
 * found at or before it belongs to the week-ago state, one after it to this
 * week. A `found_at` that does not parse counts in the total and in neither
 * window. No field is ever `Infinity` or `NaN`.
 */
export function computeDashboardStats(
  rows: readonly DashboardJobRow[],
  now: number,
): DashboardStats {
  const weekAgo = now - WEEK_MS;

  const scoresNow: number[] = [];
  const scoresThen: number[] = [];
  const companies = new Set<string>();
  let jobsThisWeek = 0;
  let totalThen = 0;

  for (const row of rows) {
    const foundMs = row.found_at === null ? NaN : Date.parse(row.found_at);
    const known = Number.isFinite(foundMs);
    const isThen = known && foundMs <= weekAgo;
    if (known && foundMs > weekAgo) jobsThisWeek += 1;
    if (isThen) totalThen += 1;

    if (row.match_score !== null && Number.isFinite(row.match_score)) {
      scoresNow.push(row.match_score);
      if (isThen) scoresThen.push(row.match_score);
    }

    // Researched by the shared test (`researchedAtOf`), the one the chart and
    // Recent Activity use. The card counts distinct companies (spec), so a
    // researched job saved with no company adds no name here, while the chart
    // and the activity list, which count jobs, still include it.
    if (row.researched_at !== null && row.company !== null) {
      const name = row.company.trim().toLowerCase();
      if (name !== "") companies.add(name);
    }
  }

  const totalJobs = rows.length;
  const avgNow = mean(scoresNow);
  const avgThen = mean(scoresThen);

  return {
    totalJobs,
    totalJobsTrendPct:
      totalThen === 0
        ? null
        : finiteOrNull(((totalJobs - totalThen) / totalThen) * 100),
    avgMatchRate: avgNow,
    avgMatchTrendPoints:
      avgNow === null || avgThen === null ? null : finiteOrNull(avgNow - avgThen),
    companiesResearched: companies.size,
    jobsThisWeek,
  };
}
