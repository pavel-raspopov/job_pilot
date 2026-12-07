## 1. Reads and merge

- [x] 1.1 Before writing the loader, confirm both D1 reads work through the SDK. Use a
  throwaway scratchpad script, or a temporary `console.log` in the page that is reverted
  afterwards, for the signed-in user:
  - **Runs:** `completed` status, `completed_at` not null, ordered by `completed_at`
    descending, limit 10.
  - **Research:** `company_research` not null, ordered by `company_research->>researchedAt`
    descending with `nullsFirst: false`, limit 10.

  Verify that the rows match a `run-raw-sql` query of the same thing, in the same order,
  and that `researched_at` comes back as a string. If either the JSON-path order or
  `nullsFirst` is rejected, use D1's fallback and record it.
- [x] 1.2 Create `lib/dashboard-activity.ts` with the row types, the 10-entry constant and
  the pure `buildActivityEntries(runs, research, limit)` (D2, D6). Verify in the
  scratchpad `jiti` harness. Give each case a control that fails against a deliberately
  broken rule:
  - no rows: `[]`;
  - a run 10 minutes ago, a research 1 hour ago and a run 2 hours ago come out in that
    order;
  - 8 runs and 6 research rows with limit 10 give the 10 newest;
  - a run and a research at the same instant give `search` first, and the same order
    with the inputs reversed;
  - rows are dropped for: a missing or unparseable time, an empty title or company after
    trimming, `jobs_found` that is `null`, `-1` or `1.5`, and a non-string `id`;
  - titles and companies are trimmed;
  - ids are prefixed `run:` / `research:`, so a run and a job sharing an id do not
    collide.
- [x] 1.3 Add `loadDashboardActivity(insforge, userId)` to `lib/dashboard-activity.ts`:
  the two D1 reads with `Promise.all`, a `try/catch` with `unstable_rethrow(err)` first,
  and a return of `ActivityEntry[] | null` (D3). Verify in the harness with fake clients:
  - both reads succeed: the merged entries;
  - both empty: `[]`, not `null`;
  - the runs read returns `{ error }`: `null`, logged. The same for the research read;
  - either read throws: `null`, logged;
  - either read returns non-array `data`: `null`;
  - a Next dynamic-usage signal is rethrown, not returned as `null`;
  - both requests carry the `user_id` filter, the runs request carries
    `status = completed`, and each carries limit 10.
- [x] 1.4 Run `npx tsc --noEmit` and `npm run lint` and verify both pass.

## 2. Card and page

- [x] 2.1 In `components/dashboard/RecentActivity.tsx`, accept
  `entries: ActivityEntry[] | null` (D4):
  - remove the "Sample data" caption and its comment;
  - render the unavailable body for `null`;
  - change the search copy to "Found N new jobs for {title}", singular for 1.

  Verify with `npx tsc --noEmit`, `npm run lint`, and a harness render of four states:
  - entries of both kinds, with the right dot classes and "new" copy;
  - one search with `jobCount: 1`, reading "Found 1 new job for …";
  - `[]`: the empty state with the `/find-jobs` link and no unavailable line;
  - `null`: the unavailable line, no list, no `/find-jobs` link, no caption.

  No state shows "Sample data".
- [x] 2.2 In `app/(app)/dashboard/page.tsx`, add `loadDashboardActivity` to the
  `Promise.all`, pass its result to `RecentActivity`, and pass `null` without a session
  (D5). Delete `loadSampleActivity`. Narrow the sample-data comment to the charts. Delete
  `sampleActivity`, its header line and any import or constant nothing else uses from
  `lib/dashboard-mock.ts`. Verify:
  - `npx tsc --noEmit` and `npm run lint` pass;
  - `rg sampleActivity` returns nothing;
  - in the harness, a failed session gives activity `null` alongside no banner and stats
    unavailable;
  - in the harness, an activity failure leaves the banner and stats untouched.
- [x] 2.3 Run `/imprint` to update the RecentActivity and Dashboard Page entries in
  `context/ui-registry.md`: the `null` state, the removed caption, the new copy, and the
  third loader. Verify the entries match their neighbours' format and keep the file's CRLF
  line endings.

## 3. Live verification

- [x] 3.1 Run `npm run build`. Verify it passes and `/dashboard` is still a dynamic route.
- [x] 3.2 Open `/dashboard` in the signed-in Browser pane. In the same minute, run one
  `run-raw-sql` query for the user: the ten newest completed runs by `completed_at` and
  the ten newest researched jobs by `researchedAt`. Merge them by D2's rules by hand.
  Verify:
  - every entry's sentence and order match the merged result;
  - every `<time dateTime>` matches its source;
  - a zero-job run reads "Found 0 new jobs for …";
  - no failed run appears;
  - search dots use the success colour and research dots use info;
  - no "Sample data" caption is on Recent Activity, while the three charts keep theirs.

  Check at 375px and 1440px, then reset the viewport with preset `desktop`.
- [ ] 3.3 Optional, if the developer runs a search or a company research during the check:
  reload `/dashboard` and verify the new entry is first, with the `jobs_found` or company
  the database recorded.

## 4. Docs and review

- [x] 4.1 Update `context/progress-tracker.md`: tick Feature 16, update Current Status, and
  add a decision entry with the `/architect` resolutions and what was verified. Update
  `context/architecture.md` where it describes the dashboard's data, and the header
  comment of `lib/dashboard-mock.ts` if it is not already done. Verify by reading the
  neighbouring entries for format, and keep each file's CRLF line endings.
- [x] 4.2 Run verification-before-completion: `npm run lint`, `npm run build` and
  `openspec validate --all --strict`, and show the output.
- [x] 4.3 Run `/feature-review` and resolve or record its findings before `/opsx-archive`.
