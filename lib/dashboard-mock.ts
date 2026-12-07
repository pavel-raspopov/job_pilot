/**
 * TEMPORARY — sample data for the Feature 14 dashboard.
 *
 * Every section fed from this file carries a visible "Sample data" caption.
 * Each export is deleted, with its caption, by the feature that wires that
 * section to the signed-in user's real data:
 *
 * - `SAMPLE_STATS`                 → Feature 15 (Stats Bar — Real Data)
 * - `sampleActivity`               → Feature 16 (Recent Activity — Real Data)
 * - `SAMPLE_RESEARCH_BY_DAY`,
 *   `SAMPLE_JOBS_BY_DAY`,
 *   `SAMPLE_MATCH_SCORE_BANDS`     → Feature 17 (Analytics Charts — PostHog Data)
 *
 * The values are the ones in `context/designs/dashboard.png`.
 */
import type { ActivityEntry, ChartPoint, DashboardStats } from "@/types";

export const SAMPLE_STATS: DashboardStats = {
  totalJobs: 284,
  totalJobsTrendPct: 12,
  avgMatchRate: 82,
  avgMatchTrendPct: 3,
  companiesResearched: 35,
  jobsThisWeek: 28,
};

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * Five entries, newest first. Timestamps are offsets from `now` rather than
 * fixed dates, so the relative times stay plausible whatever day it is.
 */
export function sampleActivity(now: number): ActivityEntry[] {
  const at = (offsetMs: number) => new Date(now - offsetMs).toISOString();
  return [
    { kind: "search", id: "sample-1", jobCount: 8, jobTitle: "Frontend Engineer", at: at(10 * MINUTE_MS) },
    { kind: "research", id: "sample-2", company: "Stripe", at: at(HOUR_MS) },
    { kind: "search", id: "sample-3", jobCount: 12, jobTitle: "React Developer", at: at(2 * HOUR_MS) },
    { kind: "research", id: "sample-4", company: "Vercel", at: at(DAY_MS) },
    { kind: "search", id: "sample-5", jobCount: 10, jobTitle: "Full Stack Engineer", at: at(DAY_MS + 2 * HOUR_MS) },
  ];
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

function byWeekday(values: readonly number[]): ChartPoint[] {
  return WEEKDAYS.map((label, i) => ({ label, value: values[i] ?? 0 }));
}

export const SAMPLE_RESEARCH_BY_DAY: ChartPoint[] = byWeekday([2, 5, 3, 8, 12, 4, 1]);

export const SAMPLE_JOBS_BY_DAY: ChartPoint[] = byWeekday([12, 45, 32, 58, 85, 40, 10]);

export const SAMPLE_MATCH_SCORE_BANDS: ChartPoint[] = [
  { label: "50-60%", value: 5 },
  { label: "60-70%", value: 15 },
  { label: "70-80%", value: 45 },
  { label: "80-90%", value: 85 },
  { label: "90-100%", value: 35 },
];
