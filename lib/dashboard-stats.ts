import { unstable_rethrow } from "next/navigation";
import type { createInsforgeServer } from "@/lib/insforge-server";
import type { DashboardStats } from "@/types";

type InsforgeServerClient = Awaited<ReturnType<typeof createInsforgeServer>>;

/** The columns the stats need, and nothing else — never the dossier itself. */
export type StatsRow = {
  id: string;
  match_score: number | null;
  found_at: string | null;
  company: string | null;
  /** `company_research->>researchedAt`: set by code on every saved dossier. */
  researched_at: string | null;
};

const SELECT =
  "id, match_score, found_at, company, researched_at:company_research->>researchedAt";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const PAGE_SIZE = 1000;
/** A ceiling, not an expected path: 50 requests is at least 50,000 jobs. */
const MAX_REQUESTS = 50;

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
  rows: readonly StatsRow[],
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One untrusted row from PostgREST, or null if it is not shaped like one. */
function parseStatsRow(row: unknown): StatsRow | null {
  if (!isRecord(row) || typeof row.id !== "string") return null;
  const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
  return {
    id: row.id,
    match_score: typeof row.match_score === "number" ? row.match_score : null,
    found_at: text(row.found_at),
    company: text(row.company),
    researched_at: text(row.researched_at),
  };
}

/**
 * The signed-in user's stats, or `null` when their jobs could not be read in
 * full. A dash is honest; a count cut short by the server's row cap is not.
 *
 * The first request asks for the exact count. Each later request starts where
 * the rows actually received end, not where a full page would, so the read is
 * complete whatever the cap is.
 *
 * Rows are kept by `id`. A search saving jobs mid-read can insert a row on an
 * earlier page (ids are random UUIDs) and push an existing row onto the next
 * one, where it is read twice. Stopping at `count` rows received would then
 * leave one existing job unread, so the read stops early only when every row
 * received was unique; otherwise it continues to an empty page. Ending with
 * fewer unique rows than `count` is a failure, never a smaller number.
 */
export async function loadDashboardStats(
  insforge: InsforgeServerClient,
  userId: string,
): Promise<DashboardStats | null> {
  try {
    const rows = new Map<string, StatsRow>();
    let expected: number | null = null;
    let from = 0;

    for (let request = 0; ; request++) {
      if (request >= MAX_REQUESTS) {
        console.error("[dashboard/stats] gave up after", MAX_REQUESTS, "requests");
        return null;
      }

      const query =
        request === 0
          ? insforge.database.from("jobs").select(SELECT, { count: "exact" })
          : insforge.database.from("jobs").select(SELECT);
      const { data, error, count } = await query
        .eq("user_id", userId)
        .order("id")
        .range(from, from + PAGE_SIZE - 1);

      if (error) {
        console.error("[dashboard/stats] jobs read", error);
        return null;
      }
      if (!Array.isArray(data)) {
        console.error("[dashboard/stats] jobs read returned no rows array");
        return null;
      }

      if (expected === null) {
        if (typeof count === "number") {
          expected = count;
        } else if (data.length === 0) {
          expected = 0;
        } else {
          console.error("[dashboard/stats] rows returned with no count");
          return null;
        }
      }

      if (data.length === 0) break;

      for (const value of data) {
        const row = parseStatsRow(value);
        if (row === null) {
          console.error("[dashboard/stats] malformed jobs row");
          return null;
        }
        rows.set(row.id, row);
      }
      from += data.length;

      // Every row so far unique and the count reached: nothing can be missing.
      if (from >= expected && rows.size === from) break;
    }

    if (expected !== null && rows.size < expected) {
      console.error("[dashboard/stats] read", rows.size, "of", expected, "rows");
      return null;
    }

    return computeDashboardStats([...rows.values()], Date.now());
  } catch (err) {
    // cookies() throws a Next.js signal during static generation; swallowing
    // it would let the page be prerendered with someone's stats baked in.
    unstable_rethrow(err);
    console.error("[dashboard/stats] jobs read", err);
    return null;
  }
}
