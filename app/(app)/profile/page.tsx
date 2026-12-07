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

export default async function ProfilePage() {
  const insforge = await createInsforgeServer();
  const { data } = await insforge.auth.getCurrentUser();
  const user = data?.user;
  const email = user?.email ?? "";
  const userId = user?.id ?? "";

  let profile: Profile | null = null;
  if (user?.id) {
    const { data: rows, error } = await insforge.database
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .limit(1);
    if (error) {
      console.error("[profile/page] load", error);
    } else if (Array.isArray(rows) && rows.length > 0) {
      profile = parseProfileRow(rows[0]);
    }
  }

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
          email={email}
          userId={userId}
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
