## Context

See `proposal.md` for the Why and the source reconciliation, and
`specs/dashboard/spec.md` for the requirements. This document covers how they are met.

These facts constrain the approach:

- **The page** (`app/(app)/dashboard/page.tsx`) is an async server component.
  `loadMissingProfileFields()` creates its own server client and reads the session
  itself. Its catch runs `unstable_rethrow(err)` first, so Next's dynamic-usage signal
  from `cookies()` is never swallowed (Feature 14).
- **`StatsBar` is presentational** and already takes `null` for both trends and for the
  average. It renders the "Sample data" caption itself.
- **`DashboardStats`** in `types/index.ts` holds `totalJobs`, `totalJobsTrendPct`,
  `avgMatchRate`, `avgMatchTrendPct`, `companiesResearched` and `jobsThisWeek`.
- **RLS:** `jobs_select_own` is `user_id = auth.uid()`. Find Jobs also filters on
  `user_id` explicitly.
- **The data:** `found_at` is set once when a job is first saved, `match_score` is null
  when scoring failed, and `company_research` is a jsonb dossier whose `researchedAt` is
  always set by code (Feature 13). Live on 2026-12-07: one user, 73 jobs, 63 scored, 15
  researched across 14 companies, 18 found in the last 7 days.
- **PostgREST caps a response at a server-side row limit**, which this project has never
  needed to know. A read that stops at the cap would silently undercount.

### Files in scope

**New:** `lib/dashboard-stats.ts`.

**Modified:**
- `app/(app)/dashboard/page.tsx`;
- `components/dashboard/StatsBar.tsx`;
- `types/index.ts` (`DashboardStats` only);
- `lib/dashboard-mock.ts` (`SAMPLE_STATS` and its header line deleted).

**Docs:** `context/progress-tracker.md`, `context/ui-registry.md`, and
`context/architecture.md` where it describes the dashboard's data.

**Frozen:** one-line type or compile fixes only, and only if a named verify command fails.
No behaviour changes.
- `components/dashboard/RecentActivity.tsx` and `AnalyticsCharts.tsx`;
- `components/profile/**`, `lib/profile-completion.ts`, `lib/parse-profile.ts`;
- `app/api/**`, `agent/**`, `proxy.ts`, `app/globals.css`, and the schema.

## Goals / Non-Goals

**Goals:**
- Every card equals a direct SQL count of the same figure, at any job count.
- The maths is one pure function that a harness can call with hand-built rows and a
  fixed clock.

**Non-Goals:**
- Sharing the read with Features 16 and 17. Each later feature adds its own loader.
- Re-deriving past averages. A job scored after its first save carries today's score
  into the "7 days ago" average (see Risks).

## Decisions

### D1. Fetch three narrow columns and compute in code

`loadDashboardStats` selects `id, match_score, found_at, company` plus a research flag, for
the user's jobs, and hands the rows to `computeDashboardStats(rows, now)`.

The research flag is selected as a JSON path, `researched_at:company_research->>researchedAt`,
so the dossier itself never leaves the database. If InsForge's PostgREST rejects the
path, the fallback is selecting `company_research` and mapping it to a boolean in the
loader; task 1.1 checks this first.

**Alternatives:** a SQL function over RPC (exact, one round trip) or PostgREST
aggregates (likely disabled). Both were turned down in `/architect`: they add a migration
or a server setting on a backend that is winding down, for a dataset of tens to
thousands of rows.

### D2. Page through the rows against the exact count

The first request asks for `count: "exact"`, as Find Jobs does. The read orders by `id`
and requests `.range(from, from + 999)`, then advances `from` by the number of rows that
actually came back, until it holds `count` rows. Advancing by rows received, not by the
page size, makes the loop correct whatever the server's row cap is, including a cap
below 1000. Ordering by the primary key keeps pages stable.

These end the read as a failure, logged, and never as a smaller number:
- the first response carries no `count` while returning rows;
- a page comes back empty before `count` rows are held;
- more than 50 requests (a ceiling, not an expected path).

`id` is selected too and rows are kept by `id`. A search saving jobs mid-read can insert
a row on an earlier page (ids are random UUIDs) and push an existing row onto the next,
where it is read twice. Stopping as soon as `count` rows have arrived would then leave one
existing job unread whenever the count is an exact multiple of the page actually served
(found by `/feature-review`: 2000 rows at a 1000 cap read 1999). So the read stops early
only when every row received was unique; after a duplicate it continues to an empty page,
and ending with fewer unique rows than `count` (a deletion mid-read) is a failure. The
harness proves the loop
with fake clients that cap pages at 1000 and at 300, return no count, and return an empty
page early.

### D3. The computation

With `weekAgo = now − 7 days`:

| Field | Rule |
|---|---|
| `totalJobs` | all rows |
| `jobsThisWeek` | rows with `found_at > weekAgo` |
| `avgMatchRate` | mean of non-null `match_score`; `null` when none |
| `companiesResearched` | distinct `company.trim().toLowerCase()` over researched rows, empty names skipped |
| `totalJobsTrendPct` | `then = rows with found_at ≤ weekAgo`; `null` when `then = 0`, else `(total − then) / then × 100` |
| `avgMatchTrendPoints` | `avgNow − avgThen`, where `avgThen` is the mean score of rows with `found_at ≤ weekAgo`; `null` when either is `null` |

A `found_at` that does not parse is counted in the total but in neither window. The
result is checked with `Number.isFinite` before it is returned; anything else becomes
`null`, so the spec's "never infinite or not-a-number" holds by construction. Rounding
stays in `StatsBar`, which already rounds colour and text from the same value.

`now` is passed in, read once per request outside render, the same pattern as
`loadSampleActivity` (the React purity lint rejects `Date.now()` in render).

### D4. Rename the average's trend to say its unit

`avgMatchTrendPct` becomes `avgMatchTrendPoints`. The chip still renders "+3%", as the
design does: a change in a percentage, read as points. The rename keeps the next reader
from dividing it again. `totalJobsTrendPct` keeps its name.

### D5. One session read, two loaders

The page reads the session once and passes `insforge` and `userId` to both
`loadMissingProfileFields` and `loadDashboardStats`, run with `Promise.all`. Each loader
keeps its own `try/catch` with `unstable_rethrow(err)` first, so a failure in one never
takes down the other. If the session read itself fails, both sections take their failure
state: no banner, and stats unavailable.

The stats query filters `.eq("user_id", userId)` on top of RLS, matching Find Jobs.

### D6. The failed state in `StatsBar`

`StatsBar` takes `stats: DashboardStats | null`. With `null`, every value is "—", no
chip is rendered, every card keeps its normal subtitle, and a muted
`text-xs font-medium text-text-muted` line, "Stats unavailable", sits where the caption
was. No new tokens or layout. The caption is removed for both states.

The Jobs This Week subtitle changes from "New this week" to "Last 7 days".

## Risks / Trade-offs

- **[A job scored after its first save]** A job saved unscored and scored on a later
  search carries its current score into the "7 days ago" average. → Accepted: it moves
  the points trend by a fraction for a rare case, and recording score history is out of
  scope.
- **[An unknown row cap]** The server's cap has never been measured, and one user's 73
  rows cannot reach it live. → D2 does not depend on it; the harness's 300-row cap case
  is the proof.
- **[Two loaders, one clock]** The page and the SQL check run at slightly different
  moments. → The live check compares against counts taken in the same minute, with no
  job inside a minute of the 7-day boundary.
- **[Larger accounts]** Thousands of rows are read on every dashboard load. → Three short
  columns per row; revisit with an RPC only if the dashboard gets slow.

## Migration Plan

None. No schema change; deploying is shipping the code, and reverting the commit brings
back the sample numbers.
