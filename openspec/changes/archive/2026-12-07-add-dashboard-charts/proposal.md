## Why

The dashboard's three charts still show the design's made-up numbers under "Sample data"
captions. Feature 17 draws them from the signed-in user's own saved jobs. It is the last
of the three sections that Features 15–17 move to real data, so it ends with no sample
data left on the page.

## What Changes

- **Jobs Found Over Time** shows how many of the user's jobs were first found on each of the
  last 30 days, ending today, as an area line. It no longer shows Monday to Sunday.
- **Company Research Activity** shows how many of the user's jobs were researched on each
  of the last 7 days, ending today, as bars labelled by weekday.
- **Match Score Distribution** counts the user's scored jobs in five 20-point bands: 0–19,
  20–39, 40–59, 60–79 and 80–100%. Every scored job lands in a band. Unscored jobs are left
  out, and a muted line under the chart says how many.
- **Days are UTC calendar days.**
- **Each chart card gets a muted subtitle** where the "Sample data" caption was: "Last 30
  days", "Last 7 days" and "All time".
- **A failed read is shown as a failure.** If the user's jobs cannot be read, each chart
  says it is unavailable instead of showing an empty state. The stat cards already show
  dashes in that case.
- **The charts and stat cards share one read of the user's jobs**, so they are computed from
  the same rows and cannot disagree.
- **`lib/dashboard-mock.ts` is deleted**, along with the three "Sample data" captions and the
  requirement that marked sample sections.

### Source reconciliation (`/architect`, decided 2026-12-07)

| Conflict | Resolution |
|---|---|
| `build-plan.md` says to query PostHog `job_found` and `company_researched` events. The server has only the project token, which cannot read. PostHog still holds events for the 10 duplicate jobs that migration `005` removed. Events are sent fire-and-forget. | **Read the `jobs` table.** Jobs are dated by `found_at` and research by the dossier's `researchedAt`, the same sources as the stat cards and Recent Activity. No new secret is needed, and PostHog capture is unchanged. |
| `build-plan.md` and the design band scores 50–60 … 90–100%. Live, 48 of the 63 scored jobs score below 50 (range 0–85). | **Five equal 20-point bands from 0 to 100.** The chart keeps the design's five bars, and no scored job is hidden. |
| The current spec and charts show Monday to Sunday. `build-plan.md` says the last 30 days by day for jobs and the last 7 days by day for research. | **The plan's windows**, rolling and ending today. A fixed Monday-to-Sunday week would empty both charts every Monday. |
| A server render does not know the viewer's timezone. | **UTC days.** The result is deterministic and has no hydration mismatch. A job found at 01:30 in UTC+3 counts on the previous day. |
| Feature 16 kept its loader apart from the stats read. | **The charts share the stats read**, because they need exactly its columns. Two full paged reads of one table, taken a moment apart, could disagree during a search. |

### Language agreed

- **Job found**: one saved `jobs` row, on the UTC day of its `found_at`. That is when it was
  *first* found, because a re-found job keeps its date.
- **Research**: one job with a saved dossier, on the UTC day of its `researchedAt`.
  Researching a job again moves it to the newer day. Two jobs at one company are two
  researches.
- **Scored job**: a job with a match score. A job without one is **unscored**.
- **Score band**: a 20-point range of match score. The last band, 80–100, includes 100.
- **Failed read**: the jobs read errored, threw or came back incomplete. A user with no
  jobs is a successful read.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `dashboard`:
  - "Analytics charts" gains its data, windows, bands, subtitles, the unscored line, and
    the failed-read state;
  - "Stat cards" now says a failed jobs read also makes the charts unavailable;
  - "Sample data is marked" is removed, because no section carries sample data any more.

## Impact

**New:**
- `lib/dashboard-jobs.ts`: the user's jobs read, moved out of `lib/dashboard-stats.ts`;
- `lib/dashboard-charts.ts`: the pure chart computation.

**Modified:**
- `lib/dashboard-stats.ts`: keeps only `computeDashboardStats`;
- `app/(app)/dashboard/page.tsx`: reads jobs once, then computes stats and charts;
- `components/dashboard/AnalyticsCharts.tsx`: subtitles, the failed state, thinned date
  ticks, and the unscored line;
- `types/index.ts`: a `DashboardCharts` type.

**Deleted:** `lib/dashboard-mock.ts`.

**Unchanged:** the schema, RLS, API routes, PostHog events, Recent Activity, and what the
stat cards show.

**Docs:**
- `context/progress-tracker.md`: Feature 17, this reconciliation, and Phase 5 complete;
- `context/ui-registry.md`: the Analytics Charts and Dashboard Page entries;
- `context/architecture.md`: the lib tree and the dashboard's data.

### Human gates

- **The live check needs a signed-in Browser pane.** Signing in is the developer's job.
- **The failed-read, empty and all-unscored states are not staged on the developer's
  account.** A scratchpad `jiti` harness checks them against the real loader and
  computation, as in Features 15–16.
- **Live data is sparse.** Jobs were found on three days and research on two. The live
  check compares the charts with `run-raw-sql` and does not need a new search.

## Non-goals

- **Reading PostHog**, a PostHog personal API key, or changing any captured event.
- **The viewer's local timezone**, or a timezone setting.
- **Choosing the range in the UI**, drilling down, or a "View all".
- **Charting unscored jobs** as a sixth band.
- **A research history.** Re-research still moves a job to its newer day.
- **A migration, view, RPC or index.**
- **A test framework.** Verification is `npm run lint`, `npm run build`,
  `openspec validate --all --strict`, the harness, and a manual click-through compared
  with `run-raw-sql`.
