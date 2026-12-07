/**
 * TEMPORARY — sample data for the Feature 14 dashboard.
 *
 * Every section fed from this file carries a visible "Sample data" caption.
 * Each export is deleted, with its caption, by the feature that wires that
 * section to the signed-in user's real data:
 *
 * - `SAMPLE_RESEARCH_BY_DAY`,
 *   `SAMPLE_JOBS_BY_DAY`,
 *   `SAMPLE_MATCH_SCORE_BANDS`     → Feature 17 (Analytics Charts — PostHog Data)
 *
 * The values are the ones in `context/designs/dashboard.png`.
 */
import type { ChartPoint } from "@/types";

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
