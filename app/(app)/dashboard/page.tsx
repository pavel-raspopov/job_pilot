import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { createInsforgeServer } from "@/lib/insforge-server";
import { parseProfileRow } from "@/lib/parse-profile";
import { getProfileCompletion } from "@/lib/profile-completion";
import {
  SAMPLE_JOBS_BY_DAY,
  SAMPLE_MATCH_SCORE_BANDS,
  SAMPLE_RESEARCH_BY_DAY,
  SAMPLE_STATS,
  sampleActivity,
} from "@/lib/dashboard-mock";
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
import type { Profile } from "@/types";

const SECONDARY_BUTTON_CLASS =
  "shrink-0 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-text-primary transition-colors hover:bg-surface-secondary focus:outline-none focus:ring-1 focus:ring-accent";

/**
 * Returns the missing required fields, or `null` when the banner must not be
 * shown — including when the profile could not be read. A failed read must
 * never nag a user whose profile may well be complete, and must never take the
 * rest of the dashboard down with it.
 */
async function loadMissingProfileFields(): Promise<string[] | null> {
  try {
    const insforge = await createInsforgeServer();
    const { data, error: userError } = await insforge.auth.getCurrentUser();
    const userId = data?.user?.id;
    if (userError || !userId) {
      if (userError) console.error("[dashboard/page] profile", userError);
      return null;
    }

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
 * Outside the component so the clock read is not part of render. A server
 * component renders once per request, so one read per request is the intent.
 */
function loadSampleActivity() {
  return sampleActivity(Date.now());
}

export default async function DashboardPage() {
  const missingFields = await loadMissingProfileFields();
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

        {/* Sample data until Features 15 (stats), 16 (activity) and 17 (charts). */}
        <StatsBar stats={SAMPLE_STATS} />

        <div className="grid gap-6 lg:grid-cols-2">
          <RecentActivity entries={loadSampleActivity()} />
          <ResearchActivityChart data={SAMPLE_RESEARCH_BY_DAY} />
        </div>

        <div className="grid gap-6 xl:grid-cols-3">
          <div className="xl:col-span-2">
            <JobsFoundChart data={SAMPLE_JOBS_BY_DAY} />
          </div>
          <MatchScoreChart data={SAMPLE_MATCH_SCORE_BANDS} />
        </div>
      </div>
    </div>
  );
}
