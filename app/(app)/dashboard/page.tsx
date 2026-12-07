import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { createInsforgeServer } from "@/lib/insforge-server";
import { parseProfileRow } from "@/lib/parse-profile";
import { getProfileCompletion } from "@/lib/profile-completion";
import { loadDashboardJobs, type DashboardJobRow } from "@/lib/dashboard-jobs";
import { computeDashboardStats } from "@/lib/dashboard-stats";
import { computeDashboardCharts } from "@/lib/dashboard-charts";
import { loadDashboardActivity } from "@/lib/dashboard-activity";
import {
  EMPTY_COMPLETION_INPUT,
  ProfileAttentionBanner,
} from "@/components/profile/ProfileAttentionBanner";
import { StatsBar } from "@/components/dashboard/StatsBar";
import { RecentActivity } from "@/components/dashboard/RecentActivity";
import {
  JobsFoundChart,
  MatchScoreChart,
  ResearchActivityChart,
} from "@/components/dashboard/AnalyticsCharts";
import type { DashboardCharts, DashboardStats, Profile } from "@/types";

type InsforgeServerClient = Awaited<ReturnType<typeof createInsforgeServer>>;
type Session = { insforge: InsforgeServerClient; userId: string };

const SECONDARY_BUTTON_CLASS =
  "shrink-0 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-text-primary transition-colors hover:bg-surface-secondary focus:outline-none focus:ring-1 focus:ring-accent";

/**
 * The signed-in user, read once for every section. `null` when the session
 * cannot be read: each section then takes its own failure state.
 */
async function loadSession(): Promise<Session | null> {
  try {
    const insforge = await createInsforgeServer();
    const { data, error } = await insforge.auth.getCurrentUser();
    const userId = data?.user?.id;
    if (error || !userId) {
      if (error) console.error("[dashboard/page] session", error);
      return null;
    }
    return { insforge, userId };
  } catch (err) {
    // cookies() throws a Next.js signal during static generation; swallowing it
    // would let the page be prerendered without the user's data.
    unstable_rethrow(err);
    console.error("[dashboard/page] session", err);
    return null;
  }
}

/**
 * Returns the missing required fields, or `null` when the banner must not be
 * shown — including when the profile could not be read. A failed read must
 * never nag a user whose profile may well be complete, and must never take the
 * rest of the dashboard down with it.
 */
async function loadMissingProfileFields({
  insforge,
  userId,
}: Session): Promise<string[] | null> {
  try {
    const { data: rows, error } = await insforge.database
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .limit(1);
    if (error) {
      console.error("[dashboard/page] profile", error);
      return null;
    }

    let profile: Profile | null = null;
    if (Array.isArray(rows) && rows.length > 0) {
      profile = parseProfileRow(rows[0]);
    }
    // Same rule as the profile page's banner, so the two never disagree.
    const { missingFields } = getProfileCompletion(
      profile ?? EMPTY_COMPLETION_INPUT,
    );
    return missingFields;
  } catch (err) {
    // cookies() throws a Next.js signal during static generation; swallowing it
    // would let the page be prerendered without the user's banner.
    unstable_rethrow(err);
    console.error("[dashboard/page] profile", err);
    return null;
  }
}

/**
 * The stat cards and charts from one read of the user's jobs and one clock
 * reading, so the two can never disagree. A failed read fails both.
 *
 * Outside the component because reading the clock is impure; the page renders
 * once per request, so this is the request's time.
 */
function summariseJobs(jobs: DashboardJobRow[] | null): {
  stats: DashboardStats | null;
  charts: DashboardCharts | null;
} {
  if (jobs === null) return { stats: null, charts: null };
  const now = Date.now();
  return {
    stats: computeDashboardStats(jobs, now),
    charts: computeDashboardCharts(jobs, now),
  };
}

export default async function DashboardPage() {
  const session = await loadSession();
  // Each loader catches its own failure, so one never takes down another.
  const [missingFields, jobs, activity] = session
    ? await Promise.all([
        loadMissingProfileFields(session),
        loadDashboardJobs(session.insforge, session.userId),
        loadDashboardActivity(session.insforge, session.userId),
      ])
    : [null, null, null];
  const { stats, charts } = summariseJobs(jobs);
  const showBanner = missingFields !== null && missingFields.length > 0;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8">
      <h1 className="sr-only">Dashboard</h1>
      <div className="flex flex-col gap-6">
        {showBanner ? (
          <ProfileAttentionBanner
            missingFields={missingFields}
            aside={
              <Link href="/profile" className={SECONDARY_BUTTON_CLASS}>
                Complete Profile
              </Link>
            }
          />
        ) : null}

        <StatsBar stats={stats} />

        <div className="grid gap-6 lg:grid-cols-2">
          <RecentActivity entries={activity} />
          <ResearchActivityChart data={charts?.researchByDay ?? null} />
        </div>

        <div className="grid gap-6 xl:grid-cols-3">
          <div className="xl:col-span-2">
            <JobsFoundChart data={charts?.jobsByDay ?? null} />
          </div>
          <MatchScoreChart
            data={charts?.scoreBands ?? null}
            unscoredJobs={charts?.unscoredJobs ?? null}
          />
        </div>
      </div>
    </div>
  );
}
