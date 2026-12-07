import type { DashboardJobRow } from "@/lib/dashboard-jobs";
import type { ChartPoint, DashboardCharts } from "@/types";

const DAY_MS = 24 * 60 * 60 * 1000;
const RESEARCH_DAYS = 7;
const JOBS_DAYS = 30;

const WEEKDAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
});
const MONTH_DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
});

/** Five equal bands from 0 to 100; the last one includes 100. */
const SCORE_BANDS = ["0–19%", "20–39%", "40–59%", "60–79%", "80–100%"] as const;
const BAND_WIDTH = 20;

/** Midnight UTC of the day containing `ms`. */
function utcDay(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

/**
 * Counts per UTC day for the `days` days ending on `today`, oldest first.
 * A time that is missing, does not parse, is in the future or is older than
 * the window is not counted.
 */
function countByDay(
  times: readonly (string | null)[],
  today: number,
  days: number,
  format: Intl.DateTimeFormat,
): ChartPoint[] {
  const values = new Array<number>(days).fill(0);
  for (const time of times) {
    if (time === null) continue;
    const ms = Date.parse(time);
    if (!Number.isFinite(ms)) continue;
    const offset = (today - utcDay(ms)) / DAY_MS;
    if (offset < 0 || offset >= days) continue;
    values[days - 1 - offset] += 1;
  }
  return values.map((value, i) => ({
    label: format.format(today - (days - 1 - i) * DAY_MS),
    value,
  }));
}

/**
 * The three dashboard charts from the user's rows and one clock reading. Days
 * are UTC calendar days and "today" is the UTC day of `now`, so the server
 * render needs no timezone and the client cannot disagree with it.
 *
 * - Jobs count on the day of `found_at`, when they were first found.
 * - Research counts per job on the day of `researched_at`, which is null
 *   unless the shared `researchedAtOf` test accepted the dossier. Two jobs at
 *   one company count twice: this is activity, not the distinct-company card.
 * - A score from 0 to 100 goes to band `min(4, floor(score / 20))`. A `null`
 *   score is unscored. A score outside 0–100 cannot be stored (CHECK
 *   constraint); if one appears it is counted nowhere rather than as unscored.
 */
export function computeDashboardCharts(
  rows: readonly DashboardJobRow[],
  now: number,
): DashboardCharts {
  const today = utcDay(now);

  const bands = new Array<number>(SCORE_BANDS.length).fill(0);
  let unscoredJobs = 0;
  for (const row of rows) {
    const score = row.match_score;
    if (score === null) {
      unscoredJobs += 1;
    } else if (Number.isFinite(score) && score >= 0 && score <= 100) {
      bands[Math.min(SCORE_BANDS.length - 1, Math.floor(score / BAND_WIDTH))] += 1;
    }
  }

  return {
    researchByDay: countByDay(
      rows.map((row) => row.researched_at),
      today,
      RESEARCH_DAYS,
      WEEKDAY,
    ),
    jobsByDay: countByDay(
      rows.map((row) => row.found_at),
      today,
      JOBS_DAYS,
      MONTH_DAY,
    ),
    scoreBands: SCORE_BANDS.map((label, i) => ({ label, value: bands[i] })),
    unscoredJobs,
  };
}
