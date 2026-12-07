## 1. Read and computation

- [x] 1.1 Create `lib/dashboard-jobs.ts` by moving the paged read, the row parser and their
  constants verbatim out of `lib/dashboard-stats.ts` (D1):
  - `StatsRow` becomes `DashboardJobRow`;
  - `parseStatsRow` becomes `parseDashboardJobRow`;
  - `loadDashboardStats` becomes `loadDashboardJobs`, returning `DashboardJobRow[] | null`;
  - the log prefix becomes `[dashboard/jobs]`.

  `lib/dashboard-stats.ts` keeps only `computeDashboardStats`, unchanged apart from the
  type import. Verify that `npx tsc --noEmit` reports errors only at the page's old import.
  Then re-run the Feature 15 paging cases in the scratchpad `jiti` harness against
  `loadDashboardJobs`, recreating the harness if the scratchpad was cleared:
  - pages capped at 1000 and at 300;
  - no count;
  - an early empty page;
  - an insert and a delete mid-read;
  - an `{ error }` result and a throw;
  - the Next dynamic-usage signal rethrown.

  Each case must give the same rows or `null` as before, and each must fail against a
  deliberately broken copy.
- [x] 1.2 Add `DashboardCharts` to `types/index.ts`, next to `ChartPoint`, and create
  `lib/dashboard-charts.ts` with the pure `computeDashboardCharts(rows, now)` (D2). Verify
  in the harness with a fixed `now`, giving each case a control that fails against a
  broken rule:
  - no rows: 7, 30 and 5 points, all zero, and `unscoredJobs` 0;
  - the spec's jobs scenario (3 today, 2 yesterday, 5 forty days ago);
  - the spec's research scenario;
  - the UTC edge: `now` at 23:30 UTC and a job at 00:10 the same day count today, while a
    job at 23:59 the day before counts yesterday;
  - a window edge: offsets 29 and 30 for jobs, and 6 and 7 for research;
  - a future-dated row is skipped;
  - bands for 0, 19, 20, 59, 60, 79, 80 and 100 read 2, 1, 1, 2 and 2;
  - `null` scores count in `unscoredJobs`, while -1, 101 and `NaN` count nowhere;
  - an unparseable or `null` time is skipped;
  - `researched_at` null is not research;
  - labels: research shows weekdays ending on `now`'s UTC weekday, jobs show "Mon D"
    month-days, and all labels in each series are unique.
- [x] 1.3 Run `npx tsc --noEmit` and `npm run lint`. Verify that both pass, except for the
  page's old import, which task 2.3 fixes.

## 2. Cards and page

- [x] 2.1 In `components/dashboard/AnalyticsCharts.tsx`, make `ChartCard` take a `subtitle`
  in place of the "Sample data" caption and its comment, and accept `data: ChartPoint[] |
  null` (D3):
  - render the unavailable body for `null`, with no sr-only table;
  - give `MatchScoreChart` an `unscoredJobs` prop and the unscored line, singular for 1,
    outside the `aria-hidden` wrapper;
  - change research's value label and bar name to "Jobs researched";
  - update the components' doc comments, which still say Monday to Sunday and 50–60%.

  Verify with `npx tsc --noEmit`, `npm run lint`, and a harness render of each chart:
  - data present: the subtitle, the sr-only rows, and no "Sample data";
  - all zero: the empty state;
  - `null`: "Chart unavailable", no chart, no table, no empty-state text;
  - `unscoredJobs` 0: no line; 1: "1 unscored job not shown."; 4: "4 unscored jobs not
    shown.";
  - all-unscored: the empty state plus the line.
- [x] 2.2 On the Jobs Found X axis only, replace `interval={0}` with
  `interval="preserveStartEnd"` and `minTickGap={12}` (D4). Verify in the signed-in Browser
  pane at 375px and 1440px, with a 30-day series injected through a temporary harness page
  or by staging data in the harness render:
  - no two tick labels overlap, checked by reading each tick's `getBoundingClientRect()`
    with `javascript_tool`;
  - the first and last labels are not clipped;
  - the page does not scroll horizontally.

  If the labels collide, use D4's fallback `interval={6}` and record it. Reset the viewport
  with preset `desktop`.
- [x] 2.3 In `app/(app)/dashboard/page.tsx`, replace `loadDashboardStats` with
  `loadDashboardJobs` in the `Promise.all` (D1). Take one `now` and compute stats and
  charts from the same rows, passing `null` to both on a failed read or no session. Pass
  the three series and `unscoredJobs` to the charts. Delete the sample imports and the
  "sample data until Feature 17" comment. Delete `lib/dashboard-mock.ts` (D5). Verify:
  - `npx tsc --noEmit` and `npm run lint` pass;
  - `rg "Sample data|dashboard-mock|SAMPLE_" app components lib` returns nothing;
  - in the harness, a jobs failure gives dashes, "Stats unavailable" and three unavailable
    charts, while the banner and activity are untouched;
  - in the harness, no session gives the same failure for stats and charts, with no
    banner;
  - in the harness, an activity failure leaves the stats and charts untouched.
- [x] 2.4 Run `/imprint` to update the Analytics Charts and Dashboard Page entries in
  `context/ui-registry.md`: the subtitle slot, the unavailable state, the unscored line,
  the thinned date axis, and the shared jobs read. Verify that the entries match their
  neighbours' format and that the file keeps its CRLF line endings.

## 3. Live verification

- [x] 3.1 Run `npm run build`. Verify that it passes and that `/dashboard` is still a
  dynamic route.
- [x] 3.2 Open `/dashboard` in the signed-in Browser pane. In the same minute, run one
  `run-raw-sql` query for the user that counts:
  - jobs per UTC day of `found_at` for the 30 days ending today;
  - researched jobs per UTC day of `researchedAt` for the 7 days ending today;
  - scored jobs per 20-point band;
  - unscored jobs.

  Read the sr-only tables with `javascript_tool` and verify:
  - every day and band value equals the SQL result, including the zero days;
  - the unscored line shows the SQL count;
  - the subtitles read "Last 7 days", "Last 30 days" and "All time";
  - there is no "Sample data" anywhere on the page;
  - the computed bar and line colours equal the tokens;
  - the four stat cards still equal a `run-raw-sql` count (73 / 25% / 14 / 18 at
    planning time, or whatever is current).

  Check at 375px and 1440px, then reset the viewport with preset `desktop`.

## 4. Docs and review

- [x] 4.1 Update `context/progress-tracker.md`: tick Feature 17, mark Phase 5 complete,
  update Current Status, and add a decision entry with the `/architect` resolutions and
  what was verified. In `context/architecture.md`:
  - replace the `dashboard-mock.ts` line in the lib tree with `dashboard-jobs.ts` and
    `dashboard-charts.ts`;
  - correct the `dashboard-stats.ts` line;
  - change the Analytics row's "dashboard charts" so it no longer claims PostHog feeds
    them.

  Verify by reading the neighbouring entries for format, and keep each file's CRLF line
  endings.
- [x] 4.2 Run verification-before-completion: `npm run lint`, `npm run build` and
  `openspec validate --all --strict`, and show the output.
- [x] 4.3 Run `/feature-review` and resolve or record its findings before `/opsx-archive`.
