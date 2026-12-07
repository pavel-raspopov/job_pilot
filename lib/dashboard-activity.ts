import { unstable_rethrow } from "next/navigation";
import { researchedAtOf } from "@/lib/dashboard-jobs";
import type { createInsforgeServer } from "@/lib/insforge-server";
import { COMPANY_NOT_PROVIDED } from "@/lib/utils";
import type { ActivityEntry } from "@/types";

type InsforgeServerClient = Awaited<ReturnType<typeof createInsforgeServer>>;

/** How many entries the Recent Activity card shows. */
export const ACTIVITY_LIMIT = 10;

/** One completed `agent_runs` row, as read. Untrusted until parsed. */
export type ActivityRunRow = {
  id: string;
  job_title_searched: string | null;
  jobs_found: number | null;
  completed_at: string | null;
};

/**
 * One `jobs` row with a stored dossier, as read. Untrusted until parsed: the
 * dossier is read only to be judged by `researchedAtOf`, never shown.
 */
export type ActivityResearchRow = {
  id: string;
  company: string | null;
  /** Its `researchedAt` is overwritten when a job is researched again. */
  company_research: unknown;
};

const RUN_SELECT = "id, job_title_searched, jobs_found, completed_at";
/**
 * The whole dossier, so a job counts as researched here exactly when it does
 * on the stat card and the chart (`researchedAtOf`).
 */
const RESEARCH_SELECT = "id, company, company_research";
/**
 * Pages of research rows read to fill the list past rejected dossiers. A
 * ceiling, not an expected path: rejected dossiers are rare, and 5 pages is 50
 * rows.
 */
const RESEARCH_MAX_REQUESTS = 5;

/** An entry with its parsed time, so sorting never compares ISO strings. */
type Timed = { entry: ActivityEntry; ms: number };

const KIND_ORDER: Record<ActivityEntry["kind"], number> = { search: 0, research: 1 };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A finite epoch time, or null. `completed_at` and `researchedAt` differ in format. */
function parseTime(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function trimmed(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text === "" ? null : text;
}

function toSearch(row: unknown): Timed | null {
  if (!isRecord(row) || typeof row.id !== "string") return null;
  const ms = parseTime(row.completed_at);
  const jobTitle = trimmed(row.job_title_searched);
  const jobCount = row.jobs_found;
  if (
    ms === null ||
    jobTitle === null ||
    typeof jobCount !== "number" ||
    !Number.isInteger(jobCount) ||
    jobCount < 0
  ) {
    return null;
  }
  return {
    ms,
    entry: {
      kind: "search",
      id: `run:${row.id}`,
      jobCount,
      jobTitle,
      at: row.completed_at as string,
    },
  };
}

function toResearch(row: unknown): Timed | null {
  if (!isRecord(row) || typeof row.id !== "string") return null;
  const at = researchedAtOf(row.company_research);
  const ms = parseTime(at);
  if (at === null || ms === null) return null;
  // Research runs on jobs saved with no company (Adzuna omits it), and the job
  // list and job page show those jobs this way; dropping one would hide real
  // research.
  const company = trimmed(row.company) ?? COMPANY_NOT_PROVIDED;
  return {
    ms,
    entry: {
      kind: "research",
      id: `research:${row.id}`,
      company,
      at,
    },
  };
}

/**
 * The newest `limit` entries from both sources, newest first. A row with no
 * usable time, title or count is dropped: a blank would be invented data. A
 * research row counts only when `researchedAtOf` accepts its dossier, the test
 * the stat card and the chart use. A research row with no company keeps the
 * wording the rest of the app uses. Equal times break by kind (search first),
 * then id, so the order is the same on every render.
 */
export function buildActivityEntries(
  runs: readonly unknown[],
  research: readonly unknown[],
  limit: number,
): ActivityEntry[] {
  const timed: Timed[] = [];
  for (const row of runs) {
    const t = toSearch(row);
    if (t !== null) timed.push(t);
  }
  for (const row of research) {
    const t = toResearch(row);
    if (t !== null) timed.push(t);
  }

  timed.sort((a, b) => {
    if (a.ms !== b.ms) return b.ms - a.ms;
    const kind = KIND_ORDER[a.entry.kind] - KIND_ORDER[b.entry.kind];
    if (kind !== 0) return kind;
    return a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0;
  });

  return timed.slice(0, Math.max(0, limit)).map((t) => t.entry);
}

/**
 * The user's newest research rows, newest first, until `ACTIVITY_LIMIT` of
 * them pass `toResearch` or the rows run out; `null` when a read fails or the
 * request ceiling is hit first. A rejected dossier must not take a slot, so a
 * page holding one is followed by the next page rather than leaving the list
 * short of an older, valid entry.
 */
async function loadResearchRows(
  insforge: InsforgeServerClient,
  userId: string,
): Promise<unknown[] | null> {
  const rows: unknown[] = [];
  let accepted = 0;
  for (let request = 0; request < RESEARCH_MAX_REQUESTS; request++) {
    const from = request * ACTIVITY_LIMIT;
    const { data, error } = await insforge.database
      .from("jobs")
      .select(RESEARCH_SELECT)
      .eq("user_id", userId)
      .not("company_research", "is", null)
      // Postgres puts nulls first in a descending order; one dossier without
      // a time must not take a slot from a real entry.
      .order("company_research->>researchedAt", {
        ascending: false,
        nullsFirst: false,
      })
      .order("id")
      .range(from, from + ACTIVITY_LIMIT - 1);

    if (error) {
      console.error("[dashboard/activity] research read", error);
      return null;
    }
    if (!Array.isArray(data)) {
      console.error("[dashboard/activity] research read returned no rows array");
      return null;
    }
    for (const row of data) {
      rows.push(row);
      if (toResearch(row) !== null) accepted += 1;
    }
    if (accepted >= ACTIVITY_LIMIT || data.length < ACTIVITY_LIMIT) return rows;
  }
  console.error(
    "[dashboard/activity] gave up after",
    RESEARCH_MAX_REQUESTS,
    "research pages",
  );
  return null;
}

/**
 * The signed-in user's recent activity, or `null` when either source could
 * not be read. A list missing one source would still look complete and
 * correctly ordered, so a partial read is a failure, never a shorter list.
 *
 * Each source is read newest first and capped at the entry limit: the newest
 * entries overall are always among the newest of each source.
 */
export async function loadDashboardActivity(
  insforge: InsforgeServerClient,
  userId: string,
): Promise<ActivityEntry[] | null> {
  try {
    const [runs, research] = await Promise.all([
      insforge.database
        .from("agent_runs")
        .select(RUN_SELECT)
        .eq("user_id", userId)
        .eq("status", "completed")
        .not("completed_at", "is", null)
        .order("completed_at", { ascending: false })
        // Equal times at the cutoff must fetch the same rows every render; id
        // ascending matches the merge's own tie-break.
        .order("id")
        .limit(ACTIVITY_LIMIT),
      loadResearchRows(insforge, userId),
    ]);

    if (runs.error) {
      console.error("[dashboard/activity] runs read", runs.error);
      return null;
    }
    if (research === null) return null;
    if (!Array.isArray(runs.data)) {
      console.error("[dashboard/activity] runs read returned no rows array");
      return null;
    }

    return buildActivityEntries(runs.data, research, ACTIVITY_LIMIT);
  } catch (err) {
    // cookies() throws a Next.js signal during static generation; swallowing
    // it would let the page be prerendered with someone's activity baked in.
    unstable_rethrow(err);
    console.error("[dashboard/activity] read", err);
    return null;
  }
}
