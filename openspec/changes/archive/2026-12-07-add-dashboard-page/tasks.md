## 1. Dependency and data contract

- [x] 1.1 Install `recharts@3.11.1` and `react-is@19.2.4` as exact pins
  (`npm i -E`). Verify that `package.json` lists both without `^`, and that
  `npm ls recharts react-is` resolves `recharts@3.11.1` with `react-is@19.2.4` at the
  top level. Add a recharts section to `context/library-docs.md`: the pin and why, the
  `react-is` match rule, client-only rendering, `var()` colours, `initialDimension`,
  and `accessibilityLayer={false}` plus the `sr-only` table (D6, D8). Verify by reading
  the neighbouring sections for style.
- [x] 1.2 Add `DashboardStats`, `ActivityEntry` and `ChartPoint` to `types/index.ts`
  (D3). Create `lib/dashboard-mock.ts` with `SAMPLE_STATS`, `sampleActivity(now)` and
  the three `ChartPoint[]` constants, using the design's values. Give it a top comment
  naming the feature that removes each export. Verify with `npx tsc --noEmit` and
  `npm run lint`.

## 2. Shared attention banner

- [x] 2.1 Before editing, open `/profile` in the signed-in pane and save the banner
  `<section>`'s `outerHTML` to the scratchpad. If the dev profile is complete, record
  that the banner is absent, and capture it instead in 2.2's harness render.
- [x] 2.2 Create `components/profile/ProfileAttentionBanner.tsx` (D5), moving the markup
  verbatim and adding the `aside` slot. Move `EMPTY_COMPLETION_INPUT` into it as an
  export, and switch `app/(app)/profile/page.tsx` to the component. Verify with
  `npx tsc --noEmit` and `npm run lint`. Then reload `/profile` and verify that the
  banner's `outerHTML` equals the one saved in 2.1 (or that it is still absent), and
  that the form still renders.

## 3. Page, stats and activity

- [x] 3.1 Rewrite `app/(app)/dashboard/page.tsx` per D1: the session read, the guarded
  profile read, the banner with the "Complete Profile" link, the `sr-only` h1, the
  grids, and `px-4 sm:px-8`. Use temporary placeholders for the three chart slots.
  Verify with `npx tsc --noEmit` and `npm run lint`, and in the pane that `/dashboard`
  renders with the banner state that matches `/profile`.
- [x] 3.2 Create `components/dashboard/StatsBar.tsx` (D2, D4, D7) and render it. In the
  pane, verify:
  - the four labels are in spec order;
  - the values are 284, 82%, 35 and 28;
  - the +12% and +3% chips use the success wash;
  - there is one "Sample data" caption.

  Then temporarily pass `avgMatchRate: null` and a `totalJobsTrendPct` of `-4`, and
  verify the card shows "—" (not 0%) and the chip uses the neutral wash, then revert.
- [x] 3.3 Create `components/dashboard/RecentActivity.tsx` (D10) and render it with
  `sampleActivity(Date.now())`. In the pane, verify:
  - five entries, newest first;
  - search dots use `bg-success-alt` and research dots `bg-info` (computed
    `background-color` matches the token values);
  - each time is in a `<time dateTime>`;
  - the connector is absent after the last entry.

  Then temporarily pass `[]` and verify the empty state and its `/find-jobs` link, then
  revert.

## 4. Charts

- [x] 4.1 Create `components/dashboard/AnalyticsCharts.tsx` (`"use client"`) with
  `ResearchActivityChart` (D6, D7, D8), and replace its placeholder in `page.tsx`.
  Verify that it renders seven bars labelled Mon to Sun.
- [x] 4.2 Add `JobsFoundChart`, an area line with the accent gradient, in the
  `lg:col-span-2` slot. Verify the line and fill render, and the Mon to Sun ticks.
- [x] 4.3 Add `MatchScoreChart`, five bars labelled 50-60% to 90-100%. Verify all five
  tick labels show.
- [x] 4.4 In the pane, read the computed `fill` or `stroke` of a bar or path from each
  chart. Verify they resolve to `--color-info`, `--color-accent` and `--color-success`,
  not black. In the accessibility tree, verify that each chart's SVG is hidden and its
  `sr-only` table lists every label and value. Then temporarily pass an all-zero array
  to one chart and `[]` to another, verify each shows its empty-state message with no
  axes, and revert.
- [x] 4.5 Screenshot the full page at desktop width beside `context/designs/dashboard.png`,
  and list any visual difference other than the Sample data captions and the activity
  dot colours (decided in the proposal).

## 5. Whole-page checks

- [x] 5.1 Phone width (`resize_window` mobile, then reset to desktop). Verify that
  `document.documentElement.scrollWidth <= innerWidth`, that every card is full width in
  one column, that the five band labels do not overlap (D9), and that the banner fits on
  both `/dashboard` and `/profile`. Screenshot it.
- [x] 5.2 Verify that `read_console_messages` shows no errors, no hydration warnings and
  no recharts zero-size warnings on `/dashboard` or `/profile`, and that the server log
  is clean.
- [x] 5.3 Banner states. With the developer's real profile, verify that the dashboard and
  `/profile` show the same banner state and the same missing fields. For the other
  state (human gate: the saved profile is not edited), run a scratchpad `jiti` harness
  that renders `ProfileAttentionBanner` through the page's decision with a complete and
  an incomplete staged profile. Verify banner absent and present respectively. Then
  verify the profile-read failure path by reading the guard, and say in the tracker that
  it was not exercised live.

## 6. Build and docs

- [x] 6.1 *(Done. Lint, tsc, build and validate (7 specs) pass. Next 16's build table prints no per-route sizes, so instead of a HEAD build the check read every route's client-reference manifest: the only chunk containing recharts (442 KB) is referenced by /dashboard alone. The build also exposed the profile-read catch swallowing Next's DYNAMIC_SERVER_USAGE signal; fixed with unstable_rethrow and covered by an 8-case harness with a failing control.)* Run `npm run lint`, `npx tsc --noEmit`, `npm run build` and
  `openspec validate --all --strict`, and show the output. All four must pass. In the
  build output, compare first-load JS for `/find-jobs` and `/profile` against a build of
  `HEAD` before the change, and verify they did not grow by the recharts chunk.
- [x] 6.2 Run `/imprint` to record in `context/ui-registry.md`:
  - the three dashboard components;
  - the stat card and trend chip;
  - the activity timeline and dot;
  - the chart card, with chart colours and the `sr-only` table;
  - the Sample data caption;
  - `ProfileAttentionBanner`;
  - the `p-0` and `px-4 sm:px-8` overrides.

  Update the **Dashboard Page** entry. In `context/ui-tokens.md`, rename the "Resume
  Tailoring Activity" chart row to Company Research Activity. Then run
  `/impeccable document`, since these are the first charts. Verify by reading the
  neighbouring entries.
- [x] 6.3 Update `context/progress-tracker.md`: tick Feature 14, set the current status to
  Feature 15, and add a decision entry with the `/architect` resolutions and 5.3's
  limitation. Verify by reading the neighbouring entries.
- [x] 6.4 *(Done 2026-12-07: lint, tsc, build and strict validate pass. `/feature-review` and a live Browser-pane check found 1 Important, fixed and re-verified by a 7-case render check with a failing control, and 2 Minors, deferred in `memory.md`. Spec synced to `openspec/specs/dashboard/`; `/remember save` run before the commit.)* Run `/verification-before-completion`, then `/feature-review`, then
  `/opsx-archive`. Then run `/remember save` and commit on `main` with a one-line
  message, staging `memory.md` with the work.
