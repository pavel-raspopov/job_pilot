import { redirect } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { createInsforgeServer } from "@/lib/insforge-server";
import { parseProfileRow } from "@/lib/parse-profile";
import { getProfileCompletion } from "@/lib/profile-completion";
import { CompletionIndicator } from "@/components/profile/CompletionIndicator";
import {
  EMPTY_COMPLETION_INPUT,
  ProfileAttentionBanner,
} from "@/components/profile/ProfileAttentionBanner";
import { ProfileForm } from "@/components/profile/ProfileForm";
import type { Profile } from "@/types";

const SECONDARY_LINK_CLASS =
  "rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-text-primary transition-colors hover:bg-surface-secondary focus:outline-none focus:ring-1 focus:ring-accent";

type ProfileLoad =
  | { status: "loaded"; profile: Profile | null }
  | { status: "failed" };

/**
 * The stored profile, `null` for a user who has never saved one, or `failed`
 * when it could not be read. The distinction is the whole point: rendering an
 * empty form after a failed read showed every field as missing, and the next
 * Save wrote that empty form over the real profile.
 */
async function loadProfile(
  insforge: Awaited<ReturnType<typeof createInsforgeServer>>,
  userId: string,
): Promise<ProfileLoad> {
  const { data: rows, error } = await insforge.database
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .limit(1);
  if (error) {
    console.error("[profile/page] load", error);
    return { status: "failed" };
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    return { status: "loaded", profile: null };
  }
  const profile = parseProfileRow(rows[0]);
  if (profile === null) {
    // A row exists but is unreadable: same danger as a failed read.
    console.error("[profile/page] profile row is malformed");
    return { status: "failed" };
  }
  return { status: "loaded", profile };
}

export default async function ProfilePage() {
  const insforge = await createInsforgeServer();
  const { data, error } = await insforge.auth.getCurrentUser();
  const user = data?.user;
  if (error || !user?.id) {
    // `proxy.ts` already redirects a request with no session; this covers a
    // session that expired or failed to read between the two, which would
    // otherwise render a form whose Save can only fail.
    redirect("/login");
  }

  const result = await loadProfile(insforge, user.id);

  if (result.status === "failed") {
    return (
      <div className="mx-auto max-w-[1440px] px-8 py-8">
        <h1 className="sr-only">Profile</h1>
        <section className="mx-auto max-w-4xl rounded-2xl border border-border bg-surface p-6 py-16 text-center shadow-card">
          <CircleAlert
            className="mx-auto h-6 w-6 text-error"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm text-text-muted" role="alert">
            Could not load your profile. Nothing has been changed — this is
            usually temporary.
          </p>
          <div className="mt-4 flex justify-center">
            {/* A plain anchor: a full reload is the retry. */}
            <a href="/profile" className={SECONDARY_LINK_CLASS}>
              Try again
            </a>
          </div>
        </section>
      </div>
    );
  }

  const { profile } = result;
  const completion = getProfileCompletion(profile ?? EMPTY_COMPLETION_INPUT);
  const showBanner = completion.missingFields.length > 0;

  return (
    <div className="mx-auto max-w-[1440px] px-8 py-8">
      <h1 className="sr-only">Profile</h1>
      <div className="mx-auto flex max-w-4xl flex-col gap-6">
        {showBanner ? (
          <ProfileAttentionBanner
            missingFields={completion.missingFields}
            aside={<CompletionIndicator percentage={completion.percentage} />}
          />
        ) : null}

        <ProfileForm
          email={user.email ?? ""}
          userId={user.id}
          profile={profile}
          hasResume={Boolean(
            profile?.resume_pdf_key ?? profile?.resume_pdf_url,
          )}
          hasGeneratedResume={Boolean(profile?.generated_resume_key)}
          // Computed, not the persisted `is_complete` flag, so the generation
          // gate and the attention banner above can never disagree about
          // whether the profile is finished.
          isProfileComplete={completion.isComplete}
        />
      </div>
    </div>
  );
}
