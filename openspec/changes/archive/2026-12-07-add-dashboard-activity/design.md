## Context

`proposal.md` gives the Why and the source reconciliation, and `specs/dashboard/spec.md`
the requirements. This document covers how they are met.

These facts constrain the approach:

- **The page** (`app/(app)/dashboard/page.tsx`) reads the session once (`loadSession`),
  then runs `loadMissingProfileFields` and `loadDashboardStats` with `Promise.all`. Each
  loader takes the shared session and has its own `try/catch` with
  `unstable_rethrow(err)` first, and a failure returns `null` (Features 14–15).
- **`RecentActivity` is presentational.** It takes `entries: ActivityEntry[]`, shows the
  first ten **in the order given** (it does not sort), and renders the "Sample data"
  caption and the empty state itself. The two `ActivityEntry` kinds, `search` and
  `research`, already exist in `types/index.ts` and need no change.
- **`agent_runs`** has `status`, `job_title_searched`, `jobs_found`, `started_at` and
  `completed_at`. It has no `created_at`. `app/api/agent/find/route.ts` inserts each run as
  `running` and `finishRun` sets `completed` or `failed`, `jobs_found` and `completed_at`
  together. `jobs_found` counts jobs the run *newly saved*. Live on 2026-12-07: 13
  completed runs (4 with `jobs_found = 0`) and 5 failed runs. Every finished run has a
  `completed_at`.
- **Research** lives in `jobs.company_research`. `researchedAt` is set with
  `new Date().toISOString()` by `agent/research.ts`, and re-research overwrites it. Live:
  15 researched jobs, all with a `researchedAt`. Feature 15 already selects it as the JSON
  path `researched_at:company_research->>researchedAt`, so the dossier never leaves the
  database.
- **RLS** scopes both tables to `auth.uid()`. The app still filters `user_id` explicitly on
  every read.
- **`formatRelativeDate`** (`lib/utils.ts`) gives "Just now" under an hour, then hours,
  "Yesterday", days, and a date after 30 days. It stays as it is.

### Files in scope

**New:** `lib/dashboard-activity.ts`.

**Modified:**
- `app/(app)/dashboard/page.tsx`;
- `components/dashboard/RecentActivity.tsx`;
- `lib/dashboard-mock.ts` (`sampleActivity` and its header line deleted).

**Docs:** `context/progress-tracker.md`, `context/ui-registry.md` (RecentActivity and
Dashboard Page entries), and `context/architecture.md` where it describes the dashboard's
data.

**Frozen:** one-line type or compile fixes only, and only if a named verify command fails.
No behaviour changes.
- `types/index.ts`, `lib/dashboard-stats.ts`, `components/dashboard/StatsBar.tsx` and
  `AnalyticsCharts.tsx`;
- `lib/utils.ts`, `app/api/**`, `agent/**`, `proxy.ts`, `app/globals.css`, and the schema.

## Goals / Non-Goals

**Goals:**
- The card equals a direct SQL read of the user's ten newest completed runs and
  researched jobs, merged by time.
- The merge is one pure function that a harness can call with hand-built rows.
- Two small reads with no paging. Ten entries never need more than ten rows per source.

**Non-Goals:**
- Sharing a read with the stats loader. Its rows carry no run data and are unordered, and
  a combined loader would couple two failure states the page keeps apart.
- Fixing re-research history or dossiers rejected by `parseCompanyDossier` (see Risks).

## Decisions

### D1. Two ordered, limited reads, run in parallel

`loadDashboardActivity(insforge, userId)` makes two reads with `Promise.all`. Each one
asks for the newest ten rows only:

- **Runs:** `agent_runs`, selecting `id, job_title_searched, jobs_found, completed_at`. The
  filter is `.eq("user_id", userId)`, `.eq("status", "completed")` and `completed_at` not
  null. The read is ordered by `completed_at` descending, then `id`, with `.limit(10)`.
- **Research:** `jobs`, selecting `id, company, researched_at:company_research->>researchedAt`.
  The filter is `.eq("user_id", userId)` and `company_research` not null. The read is
  ordered by `company_research->>researchedAt` descending with nulls last, then `id`,
  with `.limit(10)`.

**Why the `id` tie-break (review fix):** without it, two rows with the same time at the
ten-row cutoff could be fetched in either order, so the card's tenth entry could change
between renders. Ordering by `id` ascending in both reads matches D2's in-memory tie-break,
which compares the prefixed ids in ascending order.

**Why ten from each is enough:** the ten newest entries overall are always among the ten
newest of each source. One source can supply at most ten of them.

**Why order in the database:** reading every researched job to sort in code would bring
back the paging problem Feature 15 solved, for no gain.

**Nulls last matters.** Postgres sorts nulls first in a descending order, so one job whose
dossier has no `researchedAt` would take a slot ahead of real entries. Every live dossier
has one, but nothing in the schema enforces it.

**Alternatives considered:**
- *Order by `found_at` or `updated_at`.* Both are the wrong time.
- *A SQL view or RPC that unions both sources.* That is a migration on a backend that is
  winding down. The proposal rules it out.

**Unverified:** whether the SDK passes a JSON-path `order` and `nullsFirst: false` through
to PostgREST. Task 1.1 checks this before anything is built on it.
- **Fallback if the JSON-path order is rejected:** read the researched jobs with the stats
  loader's paged pattern and sort in code. This is the larger read; record it in the
  tracker if it is needed.
- **Fallback if only `nullsFirst` is rejected:** filter
  `company_research->>researchedAt` not null instead.

### D2. A pure merge, with each row validated

`buildActivityEntries(runs, research, limit)` takes the raw rows and returns
`ActivityEntry[]`:

1. **Parse each row defensively, as `parseStatsRow` does.** Drop a row and log nothing in
   any of these cases:
   - a non-string `id`;
   - a time that is missing or does not parse to a finite date;
   - a run whose `job_title_searched` is empty after trimming;
   - a run whose `jobs_found` is not a non-negative integer;

   A research row whose `company` is null or blank is **kept**, with `company` set to
   `COMPANY_NOT_PROVIDED` from `lib/utils.ts` (review fix). Research supports jobs with no
   company (`agent/research.ts`), and Adzuna saves a missing employer as `null`, so this
   is a real path, not a malformed row. Titles and companies are shown trimmed. The `at` field keeps the stored ISO string,
   which is what `<time dateTime>` receives.
2. **Use prefixed ids:** `run:{id}` and `research:{id}`. They are React keys, and the
   prefixes keep them unique across the two tables.
3. **Sort by time, newest first.** Ties break by kind (`search` before `research`) and then
   by id, so the order is stable across renders (spec: "same order on every render").
4. **Slice to `limit`.** The page passes 10.

**Alternatives considered:**
- *Sort in `RecentActivity`.* That would put logic in a presentational component, and the
  harness would then have to render to test the order. The loader owns the order and the
  component trusts it, as Feature 14 noted.
- *Drop a research row with no company.* This was the first design and the review
  rejected it: it hid real research and cost the card a slot. The fallback is the one
  Find Jobs and the job page already show, so the three never disagree.

### D3. Either read failing fails the whole card

The loader returns `null` if either read errors, throws, or returns data that is not an
array. A list missing one source would still look complete and correctly ordered, which
is a lie the user cannot detect.

- No session also means `null`.
- The catch runs `unstable_rethrow(err)` first and logs with the
  `[dashboard/activity]` prefix.
- Zero rows from both reads is success, and yields `[]`.

**Alternative considered:** *show whichever source loaded.* It was rejected for the
reason above. The stats card made the same call (Feature 15, D6).

### D4. `RecentActivity` takes `null` and says "new"

The prop becomes `entries: ActivityEntry[] | null`.

- **`null`:** the header stays, and the body is the empty state's centred layout
  (`px-6 py-16 text-center`, the `Activity` icon in `text-text-muted`) with the line
  "Activity unavailable. Try reloading the page." It has no Find Jobs link, because
  sending a user to search when their searches failed to load is the wrong prompt.
- **`[]`:** the existing empty state, unchanged.
- **The "Sample data" caption and its comment are removed.** The header then holds only
  the `<h2>`.
- **`describe` reads "Found N new jobs for {title}",** with "job" singular for N = 1.
- **The entry text carries `wrap-anywhere`** (review fix). A title can be 100 characters
  with no spaces, and unbroken it widened the phone layout to 804px. `break-words` is not
  enough here: the card is a grid item, which grows to its content's min-content width,
  and `overflow-wrap: break-word` does not lower that width. `anywhere` does.

Every class is an existing token class from the empty state, so no visual decision is
open and `/impeccable shape` is not needed.

### D5. The page runs three loaders together

`DashboardPage` adds `loadDashboardActivity(session.insforge, session.userId)` to the
existing `Promise.all`, and passes `null` when there is no session.

- `loadSampleActivity` and the `sampleActivity` import are deleted.
- The "Sample data until Features 16 and 17" comment narrows to the charts.
- In `lib/dashboard-mock.ts`, `sampleActivity` and its header line go. So do the
  `ActivityEntry` import and any time constants nothing else uses.

### D6. Its own file, mirroring `lib/dashboard-stats.ts`

`lib/dashboard-activity.ts` exports the pure `buildActivityEntries` and the loader. It
declares its own row types (`ActivityRunRow`, `ActivityResearchRow`) beside them, as
`StatsRow` is declared in its file. The 10-entry limit is a named constant there.
`RecentActivity` keeps its own `slice(0, 10)` as a display cap.

## Risks / Trade-offs

- **Re-research overwrites `researchedAt`.** A job researched twice shows one entry at the
  newer time, and the earlier research disappears from the feed. → This is accepted and
  specified. A real history needs a log table, which is a Non-goal.
- **A dossier with `researchedAt` that `parseCompanyDossier` rejects** would be listed here
  but show as unresearched on the job page. This is the same open question as Feature 15,
  and no code writes such a dossier. → It stays an open question.
- **A run whose `finishRun` write failed stays `running`** and is never listed, even
  though its jobs were saved. → This is correct by the spec: the run did not record that
  it completed. Its jobs still count in the stat cards.
- **Live data has no running runs and no run with 1 new job.** → The harness covers the
  singular case, running runs and the failed read. The live check covers the zero-new-job
  copy and the interleaving.
- **"Found 0 new jobs" departs from the design's "Found X jobs".** → The developer decided
  this on 2026-12-07. It is recorded in the proposal and goes in the tracker.

## Migration Plan

None. There is no schema or data change. Rolling back means reverting the commit, which
puts the sample data back.
