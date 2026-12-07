## 1. Data contract and loader

- [x] 1.1 Before writing the loader, confirm the JSON-path select (D1) works through the
  SDK. Run a throwaway scratchpad script, or a temporary `console.log` in the page that
  is reverted afterwards, that selects
  `id, match_score, found_at, company, researched_at:company_research->>researchedAt`
  with `count: "exact"` and `.range(0, 999)` for the signed-in user. Verify that rows
  come back with `researched_at` as a string or null and that `count` is 73 (or the
  current `run-raw-sql` total). If the path is rejected, record it and use D1's fallback.
- [x] 1.2 In `types/index.ts`, rename `DashboardStats.avgMatchTrendPct` to
  `avgMatchTrendPoints` with a comment giving its unit (D4), and update `StatsBar.tsx`
  and `lib/dashboard-mock.ts` to match. Verify with `npx tsc --noEmit` and
  `npm run lint`.
- [x] 1.3 Create `lib/dashboard-stats.ts` with the pure
  `computeDashboardStats(rows, now)` (D3). Verify in the scratchpad `jiti` harness, each
  case with a control that fails against a deliberately broken rule:
  - no rows: zeros, average and both trends `null`;
  - scores 80, 60 and null: average 70, total 3;
  - "Stripe", "Stripe", " stripe " and an empty company, all researched: 1;
  - 50 rows at or before `weekAgo` and 10 after: `+20`, `jobsThisWeek` 10;
  - a row exactly at `weekAgo` counts as "a week ago", not "this week";
  - every row after `weekAgo`: total trend `null`;
  - average then 72, now 69: points trend `-3`;
  - no scored row before `weekAgo`: points trend `null`;
  - an unparseable `found_at`: counted in the total only;
  - no returned field is `Infinity` or `NaN` in any case.
- [x] 1.4 Add `loadDashboardStats(insforge, userId)` to `lib/dashboard-stats.ts`: the
  `.eq("user_id", userId)` read ordered by `id`, paged against the exact count (D2),
  rows kept by `id`, `try/catch` with `unstable_rethrow(err)` first, returning
  `DashboardStats | null`. Verify in the harness with fake clients:
  - pages capped at 1000 over 2003 rows: total 2003;
  - pages capped at 300 over 2003 rows: total 2003;
  - no `count` with rows: `null`;
  - an empty page before `count` is reached: `null`;
  - an `{ error }` response and a thrown error: `null`, each logged;
  - a Next dynamic-usage signal: rethrown, not returned as `null`;
  - the request carries the `user_id` filter.

## 2. Page and stat cards

- [x] 2.1 In `components/dashboard/StatsBar.tsx`, accept `stats: DashboardStats | null`
  (D6). Remove the "Sample data" caption; for `null`, render "—" on every card with no
  chip and a muted "Stats unavailable" line in its place. Change the Jobs This Week
  subtitle to "Last 7 days". Verify with `npx tsc --noEmit`, `npm run lint`, and a
  harness render of three states: real numbers with both chips, zero jobs (zeros, a dash,
  no chips, no notice), and `null` (four dashes, no chips, the notice, no caption).
- [x] 2.2 In `app/(app)/dashboard/page.tsx`, read the session once and run
  `loadMissingProfileFields` and `loadDashboardStats` with `Promise.all` (D5). Read
  `now` outside render, pass the stats to `StatsBar`, and keep the "Sample data" comment
  accurate for activity and charts only. Delete `SAMPLE_STATS` and its header line from
  `lib/dashboard-mock.ts`. Verify with `npx tsc --noEmit`, `npm run lint`, and
  `rg SAMPLE_STATS` returning nothing. In the harness, verify that a failed session read
  gives no banner and stats unavailable, and that a stats failure leaves the banner
  decision untouched.
- [x] 2.3 Run `/imprint` for the stats failed state (`context/ui-registry.md`). Verify the
  entry matches its neighbours' format.

## 3. Live verification

- [x] 3.1 Run `npm run build`. Verify it passes and `/dashboard` is still a dynamic
  route (not prerendered).
- [x] 3.2 In the signed-in Browser pane, open `/dashboard`. In the same minute, run one
  `run-raw-sql` query for the user: total, scored average, distinct trimmed lowercased
  researched companies, jobs with `found_at > now() - 7 days`, jobs and scored average
  with `found_at <= now() - 7 days`. Verify each card's number, and each chip or
  subtitle, equals the value derived from that query by D3's rules. Verify no "Sample
  data" caption on the stats while activity and the three charts keep theirs. Check
  375px and 1440px, then reset the viewport with preset `desktop`.
- [ ] 3.3 Optional, if the developer runs a search during the check: take the SQL counts
  before and after it, reload `/dashboard`, and verify Total Jobs Found and Jobs This
  Week moved by exactly the number of rows added.

## 4. Docs and review

- [x] 4.1 Update `context/progress-tracker.md` (Feature 15 ticked, Current Status, a
  decision entry with the `/architect` resolutions and what was verified) and
  `context/architecture.md` where it describes the dashboard's data. Verify by reading
  the neighbouring entries for format; keep each file's CRLF line endings.
- [x] 4.2 Run verification-before-completion: `npm run lint`, `npm run build` and
  `openspec validate --all --strict`, showing the output.
- [x] 4.3 Run `/feature-review` and resolve or record its findings before
  `/opsx-archive`.
