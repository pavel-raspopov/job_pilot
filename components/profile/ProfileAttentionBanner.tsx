import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import type { Profile } from "@/types";

/**
 * The all-empty input to `getProfileCompletion`, for a user with no saved
 * profile row. Every required field counts as missing, so such a user sees the
 * banner on both the profile page and the dashboard.
 */
export const EMPTY_COMPLETION_INPUT: Pick<
  Profile,
  | "full_name"
  | "phone"
  | "location"
  | "work_authorization"
  | "current_title"
  | "experience_level"
  | "years_experience"
  | "skills"
  | "work_experience"
  | "education"
  | "job_titles_seeking"
  | "remote_preference"
> = {
  full_name: null,
  phone: null,
  location: null,
  work_authorization: null,
  current_title: null,
  experience_level: null,
  years_experience: null,
  skills: [],
  work_experience: null,
  education: null,
  job_titles_seeking: [],
  remote_preference: null,
};

type ProfileAttentionBannerProps = {
  /** From `getProfileCompletion(...).missingFields`; the caller renders this banner only when non-empty. */
  missingFields: string[];
  /** Right-hand slot: the completion ring on `/profile`, a link to it on the dashboard. */
  aside: ReactNode;
};

/**
 * "Profile needs attention" — shared by the profile page and the dashboard so
 * the two can never drift apart. Both decide whether to render it from the
 * same `getProfileCompletion` rule.
 */
export function ProfileAttentionBanner({
  missingFields,
  aside,
}: ProfileAttentionBannerProps) {
  return (
    // Stacks below sm: side by side, the aside squeezed the text to ~127px at 375px.
    <section className="bg-surface border border-border rounded-2xl p-6 shadow-card flex flex-col items-start gap-6 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div className="flex items-center gap-2">
          <CircleAlert className="h-4 w-4 text-error" aria-hidden="true" />
          <h2 className="text-base font-semibold text-text-primary">
            Profile needs attention
          </h2>
        </div>
        <p className="mt-1 text-sm text-text-secondary">
          Complete the missing fields to improve your chance of getting
          tailored matches and generating quality resumes.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {missingFields.map((field) => (
            <span
              key={field}
              className="rounded-full bg-error/10 px-3 py-1 text-xs font-medium uppercase tracking-wide text-error"
            >
              {field}
            </span>
          ))}
        </div>
      </div>
      {aside}
    </section>
  );
}
