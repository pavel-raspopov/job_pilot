## Why

The dashboard's Recent Activity card still shows five made-up entries under a "Sample
data" caption. Feature 16 shows the user's own searches and company research there instead.
It is the second of the three sections that Features 15–17 move to real data.

## What Changes

- **Recent Activity lists the signed-in user's own activity**, newest first, at most ten
  entries:
  - **one search entry per completed job search** (`agent_runs` with status
    `completed`), timed by `completed_at`. It reads "Found N new jobs for {job title}",
    with "job" in the singular for N = 1.
  - **one research entry per researched job**, timed by the dossier's `researchedAt`. It
    reads "Researched {company}".
- **Failed and still-running searches are not shown.** Every entry is a search or a
  research entry, and each type keeps its dot colour.
- **A failed read is shown as a failure.** If either source cannot be read, the card shows
  a muted "Activity unavailable" message. It does not show the "No activity yet" empty
  state, which would tell a user with searches that they have none. The rest of the
  dashboard still renders. A user with no searches and no research sees the existing empty
  state.
- **The activity "Sample data" caption and `sampleActivity` are removed.** The three charts
  keep their captions and sample data (Feature 17).

### Source reconciliation (`/architect`, decided 2026-12-07)

| Conflict | Resolution |
|---|---|
| `build-plan.md` says to sort by `created_at`. `agent_runs` has no such column, only `started_at` and `completed_at`, and research is stored inside `jobs.company_research`. | **Search entries use `completed_at`**, when the jobs were found. **Research entries use the dossier's `researchedAt`.** All 15 researched jobs live have one. |
| `build-plan.md` describes completed runs only. Live data has 13 completed and 5 failed runs. The card has two dot colours (success and info). | **Completed runs only.** Failed and running searches get no entry. |
| `build-plan.md` and the design read "Found X jobs". `jobs_found` counts only jobs the run *newly saved*. A search that only re-finds saved jobs records 0 (4 of the 13 completed runs). | **"Found N new jobs for {job title}".** This is true for every run, including 0. Zero-job runs stay in the list. |
| `build-plan.md` says to take "5-10 entries". | **Ten**, the cap `RecentActivity` already applies. |

### Language agreed

- **Activity entry**: one thing the user did, a completed search or a company research.
  It has a type, a sentence and a time.
- **Search entry**: one `agent_runs` row with status `completed`. Its time is
  `completed_at`, and N is `jobs_found`.
- **Research entry**: one job with a saved dossier. Its time is `researchedAt`. Researching
  the same job again replaces the dossier, so the job keeps one entry at the latest time.
  Two jobs at the same company are two entries. These are events, not the distinct count
  the Companies Researched card shows.
- **Failed read**: either query errored or threw. A user with nothing to show is a
  successful read.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `dashboard`:
  - "Recent activity" gains its sources, the entry rules, the "new jobs" wording and the
    failed-read state;
  - "Sample data is marked" no longer lists Recent Activity.

## Impact

**New:** `lib/dashboard-activity.ts`, holding the two user-scoped reads and the pure merge.

**Modified:**
- `app/(app)/dashboard/page.tsx`: loads activity alongside the profile and stats, and drops
  `loadSampleActivity`;
- `components/dashboard/RecentActivity.tsx`: takes `null` for a failed read, loses its
  caption, and says "new jobs";
- `lib/dashboard-mock.ts`: `sampleActivity` deleted.

**Unchanged:** the schema, RLS, API routes, PostHog events, `ActivityEntry`, the stat cards
and the charts.

**Docs:** `context/progress-tracker.md` (Feature 16 and this reconciliation),
`context/ui-registry.md` (the activity failed state and new copy), and
`context/architecture.md` where it describes the dashboard's data.

### Human gates

- **The live check needs a signed-in Browser pane.** Signing in is the developer's job.
- **The failed-read and empty states are not staged on the developer's account.** A
  scratchpad `jiti` harness checks them against the real loader with a fake client, as in
  Feature 15.
- **Optional:** if the developer runs a search or a research during the check, the card is
  compared against `run-raw-sql` before and after.

## Non-goals

- **Analytics charts** (Feature 17), including their captions.
- **Showing failed or running searches**, URL-imported jobs, or any other event type.
- **A research history.** Re-research keeps one entry per job. Keeping a log would need a
  migration.
- **"View all" or pagination** for activity, and finer relative times than the existing
  `formatRelativeDate`.
- **A migration, view, RPC or index.**
- **A test framework.** Verification is `npm run lint`, `npm run build`,
  `openspec validate --all --strict`, the harness, and a manual click-through compared
  against `run-raw-sql`.
