## Context

`proposal.md` gives the Why and the source reconciliation. `specs/dashboard/spec.md` gives
the requirements. This document covers how they are met.

These facts constrain the approach:

- **The page** (`app/(app)/dashboard/page.tsx`) reads the session once, then runs three
  loaders with `Promise.all`: profile, `loadDashboardStats` and `loadDashboardActivity`.
  Each loader has its own `try/catch` with `unstable_rethrow(err)` first, and a failure
  returns `null`. The charts take `SAMPLE_*` arrays from `lib/dashboard-mock.ts`.
- **`loadDashboardStats`** (`lib/dashboard-stats.ts`) is a complete paged read of the
  user's jobs. It selects `id, match_score, found_at, company,
  researched_at:company_research->>researchedAt`, which is every column the charts need.
  Paging uses an exact count and dedups by `id`, so a search inserting rows mid-read cannot
  make it short (Feature 15 review). Its pure `computeDashboardStats(rows, now)` does the
  counting.
- **`AnalyticsCharts.tsx`** is the only `"use client"` dashboard file and the only importer
  of recharts. It exports three chart components taking `data: ChartPoint[]`. `ChartCard`
  renders the title, the "Sample data" caption, the chart or empty state, and an sr-only
  table keyed by `point.label`. Every axis uses `interval={0}`.
- **Scores** are integers from 0 to 100. The route clamps and rounds them, and a CHECK
  constraint enforces the range. Unscored jobs have `match_score` null.
- **Live on 2026-12-07:** 73 jobs (10 unscored, scores 0–85), found on 2026-09-24,
  2026-10-22 and 2026-12-07, and 15 researched (14 on 2026-10-23, 1 today). All belong to
  one user.

### Files in scope

**New:**
- `lib/dashboard-jobs.ts`;
- `lib/dashboard-charts.ts`.

**Modified:**
- `lib/dashboard-stats.ts`: the read and the row parser move out;
- `app/(app)/dashboard/page.tsx`;
- `components/dashboard/AnalyticsCharts.tsx`;
- `types/index.ts`: `DashboardCharts` is added.

**Deleted:** `lib/dashboard-mock.ts`.

**Docs:**
- `context/progress-tracker.md`;
- `context/ui-registry.md`: the Analytics Charts and Dashboard Page entries;
- `context/architecture.md`: the lib tree, and the "dashboard charts" analytics row.

**Frozen:** one-line type or compile fixes only, and only if a named verify command fails.
No behaviour changes.
- `lib/dashboard-activity.ts`, `components/dashboard/StatsBar.tsx` and `RecentActivity.tsx`;
- `lib/utils.ts`, `app/api/**`, `agent/**`, `proxy.ts`, `app/globals.css`, and the schema.

## Goals / Non-Goals

**Goals:**
- Each chart equals a direct SQL count of the user's jobs, grouped by UTC day or band.
- The stat cards and charts come from one set of rows and one `now`.
- The chart computation is one pure function that a harness can call with hand-built rows
  and a fixed clock.

**Non-Goals:**
- Changing what any stat card shows. The stats computation is moved around it, not into
  it.
- Bucketing on the client, or in the viewer's timezone.

## Decisions

### D1. One jobs read, two pure computations

The paged read moves verbatim from `lib/dashboard-stats.ts` to `lib/dashboard-jobs.ts`:

- `loadDashboardJobs(insforge, userId): Promise<DashboardJobRow[] | null>`;
- the row type `StatsRow` is renamed `DashboardJobRow`, with the same fields;
- `parseStatsRow` becomes `parseDashboardJobRow`;
- the constants move with it, and the log prefix becomes `[dashboard/jobs]`.

`lib/dashboard-stats.ts` keeps only `computeDashboardStats`, which imports the row type.
`loadDashboardStats` is deleted.

The page calls `loadDashboardJobs` in its `Promise.all` in place of `loadDashboardStats`.
It then takes **one** `now = Date.now()` and computes:

- `stats = jobs && computeDashboardStats(jobs, now)`;
- `charts = jobs && computeDashboardCharts(jobs, now)`.

`null` jobs gives `null` for both.

**Why move the read rather than export it from `dashboard-stats.ts`:** it now serves two
features, and a chart module importing its data from the "stats" file would mislead the
next reader. The move is mechanical, and the harness re-runs the Feature 15 paging cases
against the new module to prove nothing changed.

**Alternatives considered:**
- *A second paged read in `lib/dashboard-charts.ts`.* It doubles the full-table reads. A
  search saving jobs between the two reads could make the charts disagree with the cards.
  Rejected by the developer.
- *Aggregate in SQL* (`date_trunc`, `width_bucket`). That needs an RPC or view, which is a
  migration on a backend that is winding down. A non-goal.

### D2. `computeDashboardCharts(rows, now)`

The function is pure, does not read the clock itself, and returns `DashboardCharts`:

```ts
type DashboardCharts = {
  researchByDay: ChartPoint[];   // 7 points, oldest first
  jobsByDay: ChartPoint[];       // 30 points, oldest first
  scoreBands: ChartPoint[];      // 5 points, 0–19 … 80–100
  unscoredJobs: number;
};
```

- **Days.** `today` is the UTC midnight of `now`. A row's day is the UTC midnight of its
  parsed time. Its offset is `(today − day) / 86_400_000`. The row counts when the offset
  is a whole number from 0 to `windowDays − 1`, stored at index `windowDays − 1 − offset`.
  Using integer day offsets avoids month arithmetic and daylight-saving issues, since UTC
  has none.
- **Which time each chart uses.** Jobs use `found_at`. Research uses `researched_at`, and
  only when it is non-null. A time that is missing or does not parse is skipped, as
  `computeDashboardStats` treats an unparseable `found_at`. A future time gives a negative
  offset and is skipped.
- **Labels** come from `Intl.DateTimeFormat("en-US", { timeZone: "UTC", … })`:
  - `{ weekday: "short" }` gives "Mon" for research;
  - `{ month: "short", day: "numeric" }` gives "Dec 7" for jobs.

  Seven consecutive weekdays are unique, and so are 30 consecutive month-days, so the
  sr-only table's `key={point.label}` stays unique.
- **Bands.** A score that is a finite number from 0 to 100 goes to band
  `min(4, floor(score / 20))`. The labels are "0–19%", "20–39%", "40–59%", "60–79%" and
  "80–100%", with an en dash as the spec writes them (the mock's "50-60%" used a hyphen).
  `null` counts as unscored. A
  non-null score outside 0–100 or non-finite is skipped and counted nowhere. The CHECK
  constraint makes that impossible, and counting it as "unscored" would be false.
- **Research is per job.** Two jobs at one company count twice. This is not the distinct
  count the Companies Researched card shows (proposal, Language).

**Alternative considered:** *Floor scores to tens and merge pairs.* It gives the same
result for integers and is harder to read.

### D3. Chart cards: subtitle, failed state, unscored line

The component props become `data: ChartPoint[] | null`. `MatchScoreChart` also takes
`unscoredJobs: number | null`. `ChartCard` changes:

- **Subtitle.** The "Sample data" `<p>` and its comment become a `subtitle` prop rendered
  with the same classes (`text-xs font-medium text-text-muted`): "Last 7 days", "Last 30
  days" and "All time". No new visual decision, so `/impeccable shape` is not needed.
- **`null` data.** The card keeps its header. The body is the empty state's centred `h-64`
  layout with the chart's own icon, and the line "Chart unavailable. Try reloading the
  page.", matching Recent Activity's wording. There is no sr-only table.
- **Unscored line.** When `unscoredJobs > 0`, a muted `mt-3 text-xs text-text-muted` line
  under the chart or empty state reads "N unscored jobs not shown." ("job" for 1). It is
  outside the `aria-hidden` wrapper, so screen readers hear it.
- **Value label.** Research's sr-only column and bar name become "Jobs researched", which
  is what is counted (D2).

### D4. Thirty date ticks at every width

`interval={0}` would draw 30 labels like "Dec 7" in about 300px at phone width. Only the
Jobs Found X axis changes, to `interval="preserveStartEnd"` with `minTickGap={12}`.
recharts then drops labels that would collide and keeps the first and last day. The
research and score axes keep `interval={0}`, since 7 and 5 labels already fit (Feature 14).

**Unverified:** that `preserveStartEnd` with these values shows no overlap at 375px and
keeps "Sun"-style edge padding from clipping the first and last label. Task 2.2 checks
this in the Browser pane. If labels still collide, the fallback is a fixed
`interval={6}`, a label every week.

### D5. Mock file and captions deleted

`lib/dashboard-mock.ts` is deleted, along with its import and the "Charts show sample data
until Feature 17" comment in the page. `rg "Sample data|dashboard-mock|SAMPLE_"` over
`app`, `components` and `lib` must return nothing.

## Risks / Trade-offs

- **UTC days are off by one for late-night or early-morning activity** away from UTC. →
  The developer accepted this and it is specified. Local time needs client bucketing, a
  non-goal.
- **Live data is sparse.** The 30-day window shows one non-zero day (18 jobs today), the
  7-day window shows one research today, and the older activity is outside both windows. →
  The charts are correct to show this. The harness covers dense and boundary data, and
  the live check compares against `run-raw-sql` per day.
- **Moving the read could regress the stat cards.** → The Feature 15 paging cases re-run
  against `loadDashboardJobs`, the live cards are re-compared with `run-raw-sql`, and
  `computeDashboardStats` is not edited.
- **The bands depart from the design's 50–100%.** → The developer decided this on
  2026-12-07. It is recorded in the proposal, and goes in the tracker.
- **A stats-only regression now also blanks the charts**, since both read the same rows. →
  This is intended: they share one source of truth (proposal).

## Migration Plan

None. There is no schema or data change. Rolling back means reverting the commit, which
brings back the mock file and the sample charts.
