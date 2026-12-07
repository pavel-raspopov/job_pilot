import { unstable_rethrow } from "next/navigation";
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

/** One researched `jobs` row, as read. Never the dossier itself. */
export type ActivityResearchRow = {
  id: string;
  company: string | null;
  /** `company_research->>researchedAt`: overwritten when a job is researched again. */
  researched_at: string | null;
};

const RUN_SELECT = "id, job_title_searched, jobs_found, completed_at";
const RESEARCH_SELECT =
  "id, company, researched_at:company_research->>researchedAt";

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
  const ms = parseTime(row.researched_at);
  if (ms === null) return null;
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
      at: row.researched_at as string,
    },
  };
}

/**
 * The newest `limit` entries from both sources, newest first. A row with no
 * usable time, title or count is dropped: a blank would be invented data. A
 * research row with no company keeps the wording the rest of the app uses. Equal times break by kind (search first), then id, so the order is
 * the same on every render.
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
      insforge.database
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
        .limit(ACTIVITY_LIMIT),
    ]);

    if (runs.error) {
      console.error("[dashboard/activity] runs read", runs.error);
      return null;
    }
    if (research.error) {
      console.error("[dashboard/activity] research read", research.error);
      return null;
    }
    if (!Array.isArray(runs.data) || !Array.isArray(research.data)) {
      console.error("[dashboard/activity] a read returned no rows array");
      return null;
    }

    return buildActivityEntries(runs.data, research.data, ACTIVITY_LIMIT);
  } catch (err) {
    // cookies() throws a Next.js signal during static generation; swallowing
    // it would let the page be prerendered with someone's activity baked in.
    unstable_rethrow(err);
    console.error("[dashboard/activity] read", err);
    return null;
  }
}
