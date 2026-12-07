import Link from "next/link";
import { Activity } from "lucide-react";
import { formatRelativeDate } from "@/lib/utils";
import type { ActivityEntry } from "@/types";

const SECONDARY_BUTTON_CLASS =
  "mt-4 inline-block rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-text-primary transition-colors hover:bg-surface-secondary focus:outline-none focus:ring-1 focus:ring-accent";

// One complete class string per entry type (ui-registry: Variant Class
// Standard). Job search = success, company research = info (Feature 16).
const DOT_RING_CLASS: Record<ActivityEntry["kind"], string> = {
  search:
    "relative z-10 mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-success-light",
  research:
    "relative z-10 mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-info-light",
};
const DOT_CLASS: Record<ActivityEntry["kind"], string> = {
  search: "h-2 w-2 rounded-full bg-success-alt",
  research: "h-2 w-2 rounded-full bg-info",
};

function describe(entry: ActivityEntry): string {
  if (entry.kind === "research") return `Researched ${entry.company}`;
  const noun = entry.jobCount === 1 ? "job" : "jobs";
  return `Found ${entry.jobCount} new ${noun} for ${entry.jobTitle}`;
}

/**
 * The newest activity entries as a timeline, in the order given: the loader
 * sorts. The dot is decorative: the sentence alone says what happened. At most
 * ten entries are shown. `null` means the activity could not be read, which
 * is never shown as "no activity".
 */
export function RecentActivity({
  entries,
}: {
  entries: ActivityEntry[] | null;
}) {
  const shown = entries === null ? null : entries.slice(0, 10);

  return (
    <section
      aria-labelledby="recent-activity-heading"
      className="bg-surface border border-border rounded-2xl shadow-card"
    >
      <div className="flex items-center justify-between gap-4 border-b border-border px-6 py-5">
        <h2
          id="recent-activity-heading"
          className="text-base font-semibold text-text-primary"
        >
          Recent Activity
        </h2>
      </div>

      {shown === null ? (
        <div className="px-6 py-16 text-center">
          <Activity
            className="mx-auto h-6 w-6 text-text-muted"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm text-text-muted">
            Activity unavailable. Try reloading the page.
          </p>
        </div>
      ) : shown.length === 0 ? (
        <div className="px-6 py-16 text-center">
          <Activity
            className="mx-auto h-6 w-6 text-text-muted"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm text-text-muted">
            No activity yet. Searches and company research will show up here.
          </p>
          <Link href="/find-jobs" className={SECONDARY_BUTTON_CLASS}>
            Find Jobs
          </Link>
        </div>
      ) : (
        <ol className="p-6">
          {shown.map((entry, i) => (
            <li key={entry.id} className="relative flex gap-4 pb-6 last:pb-0">
              {i < shown.length - 1 ? (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-2 top-5 w-px -translate-x-1/2 bg-border"
                />
              ) : null}
              <span aria-hidden="true" className={DOT_RING_CLASS[entry.kind]}>
                <span className={DOT_CLASS[entry.kind]} />
              </span>
              <div className="min-w-0">
                <p className="wrap-anywhere text-sm font-medium text-text-primary">
                  {describe(entry)}
                </p>
                <time
                  dateTime={entry.at}
                  className="mt-1 block text-xs text-text-muted"
                >
                  {formatRelativeDate(entry.at)}
                </time>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
