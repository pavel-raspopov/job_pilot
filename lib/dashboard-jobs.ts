import { unstable_rethrow } from "next/navigation";
import type { createInsforgeServer } from "@/lib/insforge-server";
import { parseCompanyDossier } from "@/lib/parse-job";

type InsforgeServerClient = Awaited<ReturnType<typeof createInsforgeServer>>;

/**
 * When a job's research was saved, or null when the job does not count as
 * researched. THE dashboard's one "is researched" test, shared by the stat
 * card, the research chart and Recent Activity, so the three cannot disagree.
 *
 * Researched means the stored value is a dossier the job page would show
 * (`parseCompanyDossier`) AND its `researchedAt` parses. A malformed dossier
 * makes the job page say "No research yet", so counting it here would show
 * research the user cannot open; a dossier with no usable time cannot be
 * placed on a day or in the activity order.
 */
export function researchedAtOf(companyResearch: unknown): string | null {
  const dossier = parseCompanyDossier(companyResearch);
  if (dossier === null) return null;
  return Number.isFinite(Date.parse(dossier.researchedAt)) ? dossier.researchedAt : null;
}

/**
 * The columns the stat cards and charts need. The dossier is read only to be
 * judged by `researchedAtOf` and is not kept. Both are computed from one read
 * of these rows, so they cannot disagree.
 */
export type DashboardJobRow = {
  id: string;
  match_score: number | null;
  found_at: string | null;
  company: string | null;
  /** `researchedAtOf(company_research)`: null when the job is not researched. */
  researched_at: string | null;
};

/**
 * The whole dossier, not `company_research->>researchedAt`: the shortcut
 * counted a dossier the job page rejects. Unresearched jobs carry a null here,
 * so the extra bytes are only those of researched jobs.
 */
const SELECT = "id, match_score, found_at, company, company_research";

const PAGE_SIZE = 1000;
/** A ceiling, not an expected path: 50 requests is at least 50,000 jobs. */
const MAX_REQUESTS = 50;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One untrusted row from PostgREST, or null if it is not shaped like one. */
function parseDashboardJobRow(row: unknown): DashboardJobRow | null {
  if (!isRecord(row) || typeof row.id !== "string") return null;
  const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
  return {
    id: row.id,
    match_score: typeof row.match_score === "number" ? row.match_score : null,
    found_at: text(row.found_at),
    company: text(row.company),
    researched_at: researchedAtOf(row.company_research),
  };
}

/**
 * Every one of the signed-in user's jobs, or `null` when they could not be
 * read in full. A dash is honest; a count cut short by the server's row cap is
 * not.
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
export async function loadDashboardJobs(
  insforge: InsforgeServerClient,
  userId: string,
): Promise<DashboardJobRow[] | null> {
  try {
    const rows = new Map<string, DashboardJobRow>();
    let expected: number | null = null;
    let from = 0;

    for (let request = 0; ; request++) {
      if (request >= MAX_REQUESTS) {
        console.error("[dashboard/jobs] gave up after", MAX_REQUESTS, "requests");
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
        console.error("[dashboard/jobs] jobs read", error);
        return null;
      }
      if (!Array.isArray(data)) {
        console.error("[dashboard/jobs] jobs read returned no rows array");
        return null;
      }

      if (expected === null) {
        if (typeof count === "number") {
          expected = count;
        } else if (data.length === 0) {
          expected = 0;
        } else {
          console.error("[dashboard/jobs] rows returned with no count");
          return null;
        }
      }

      if (data.length === 0) break;

      for (const value of data) {
        const row = parseDashboardJobRow(value);
        if (row === null) {
          console.error("[dashboard/jobs] malformed jobs row");
          return null;
        }
        rows.set(row.id, row);
      }
      from += data.length;

      // Every row so far unique and the count reached: nothing can be missing.
      if (from >= expected && rows.size === from) break;
    }

    if (expected !== null && rows.size < expected) {
      console.error("[dashboard/jobs] read", rows.size, "of", expected, "rows");
      return null;
    }

    return [...rows.values()];
  } catch (err) {
    // cookies() throws a Next.js signal during static generation; swallowing
    // it would let the page be prerendered with someone's jobs baked in.
    unstable_rethrow(err);
    console.error("[dashboard/jobs] jobs read", err);
    return null;
  }
}
