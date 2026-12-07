## Why

The dashboard's four stat cards still show the design's sample numbers (284 jobs, 82%,
35, 28) under a "Sample data" caption. Feature 15 makes them the signed-in user's own,
the first of the three sections Features 15–17 turn real.

## What Changes

- **The four stat cards show the signed-in user's numbers**, read from their `jobs` rows:
  - **Total Jobs Found**: every job saved for the user.
  - **Avg. Match Rate**: the mean `match_score` over scored jobs only. With none scored,
    the card keeps its dash.
  - **Companies Researched**: distinct companies among the user's researched jobs, so a
    company researched for two listings counts once.
  - **Jobs This Week**: jobs first found in the last 7 days (rolling, by `found_at`).
- **The two trend chips become real**, both measured against the state 7 days ago:
  - Total Jobs Found: growth of the total, in percent. No chip when the user had no jobs
    a week ago, so the card shows its "All time" subtitle.
  - Avg. Match Rate: the change of the average, in percentage points. No chip when no
    job found before that point was scored.
- **A failed read is shown as a failure.** Every card shows a dash with no chip, and a
  muted "Stats unavailable" line takes the caption's place. The rest of the dashboard
  still renders. A user with no jobs sees real zeros, which is not a failure.
- **The stats "Sample data" caption and `SAMPLE_STATS` are removed.** Activity and the
  charts keep their captions and sample data (Features 16 and 17).
- **The Jobs This Week subtitle reads "Last 7 days"**, since the window is rolling, not a
  calendar week.

### Source reconciliation (`/architect`, decided 2026-12-07)

| Conflict | Resolution |
|---|---|
| `build-plan.md` counts Companies Researched as jobs with `company_research`. The card's label says companies, and live data has 15 researched jobs for 14 companies. | **Distinct companies.** The label wins; company names are compared trimmed and case-insensitively. |
| `build-plan.md` names no trend logic, and the design shows "+12% vs last week" on Total Jobs Found. A week-on-week count would repeat the Jobs This Week card. | **Growth of the total** against the total 7 days ago. |
| `build-plan.md` says AVG, and the database is read through PostgREST, which this project uses without aggregates. | **Fetch the few columns needed and compute in code.** No migration and no RPC on a backend that is winding down. |
| Feature 14 left the trend chips' real computation to this feature. | Both chips stay, with the semantics above. |

### Language agreed

- **This week / 7 days ago**: the rolling window `now − 7 days`, on `found_at`. A job
  that is found again keeps its first `found_at`.
- **Scored job**: a job with a `match_score`. Unscored jobs count towards totals, never
  towards the average.
- **Researched job**: a job with a saved company dossier.
- **Failed read**: the jobs read errored or threw. Zero jobs is a successful read.
- **Trend**: the change against the same figure as it stood 7 days ago.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `dashboard`: the "Stat cards" requirement gains real values, trend rules, the zero-job
  and failed-read states; "Sample data is marked" no longer lists the stat cards.

## Impact

**New:** `lib/dashboard-stats.ts`, the paged jobs read and the pure computation.

**Modified:**
- `app/(app)/dashboard/page.tsx`: reads the session once, loads the stats, drops
  `SAMPLE_STATS`;
- `components/dashboard/StatsBar.tsx`: takes `null` for a failed read, loses its caption,
  new Jobs This Week subtitle;
- `types/index.ts`: the average's trend is renamed to say it is in points;
- `lib/dashboard-mock.ts`: `SAMPLE_STATS` deleted.

**Unchanged:** the schema, RLS, API routes, PostHog events, and the activity and chart
sections.

**Docs:** `context/progress-tracker.md` (Feature 15 and this reconciliation),
`context/ui-registry.md` (the stats failed state), `context/architecture.md` if the data
flow section names the dashboard's sources.

### Human gates

- **The live check needs a signed-in Browser pane.** Signing in is the developer's job.
- **The failed read and the empty states are not staged on the developer's account.**
  They are checked by a scratchpad `jiti` harness against the real loader with a fake
  client, as in Feature 14.
- **Optional:** if the developer runs a search during the check, the cards are compared
  against a row count taken before and after it.

## Non-goals

- **Recent Activity and the charts** (Features 16 and 17), including their captions.
- **New tokens, layout changes, or a new card.**
- **A SQL function, view, migration or index.**
- **Caching, Suspense or streaming** for the stats read.
- **A test framework.** Verification is `npm run lint`, `npm run build`,
  `openspec validate --all --strict`, the harness, and a manual click-through in the
  Browser pane, with every card compared against a `run-raw-sql` count.
