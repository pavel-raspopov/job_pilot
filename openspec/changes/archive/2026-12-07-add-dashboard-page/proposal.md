## Why

`/dashboard` is where every sign-in lands, and today it is one card that says "Welcome".
Phase 5 turns it into the overview the product promises: stats, recent activity and three
charts. Feature 14 builds the whole page on mock data, so that Features 15, 16 and 17 each
replace one data source and change no layout.

## What Changes

- **The dashboard page is rebuilt** to the layout of `context/designs/dashboard.png`:
  - four stat cards: Total Jobs Found, Avg. Match Rate, Companies Researched, Jobs This
    Week, with the design's "vs last week" trend chip on the first two;
  - a Recent Activity card with five entries, each a coloured dot, a sentence and a
    relative time;
  - three charts: Company Research Activity (bars, by weekday), Jobs Found Over Time
    (area line, by weekday) and Match Score Distribution (bars, five score bands).
- **Stats, activity and charts show mock data**, and each of those sections carries a
  small "Sample data" caption. The feature that wires a section to real data removes its
  caption (15: stats, 16: activity, 17: charts).
- **The incomplete-profile banner is real.** The page reads the signed-in user's profile
  and shows the banner when required fields are missing, with a link to `/profile`. It
  uses the same completeness rule as the profile page.
- **The profile page's attention banner moves into a shared component**, used by both
  pages. The profile page looks and behaves exactly as before.
- **Every chart and the activity list have an empty state**, though mock data never
  triggers one. Features 15–17 can show real, empty data without UI work.
- **New dependency:** `recharts`, pinned to an exact version, plus its `react-is` peer.

### Source reconciliation (`/architect`, decided 2026-12-07)

| Conflict | Resolution |
|---|---|
| `build-plan.md` Feature 14 lists a "Cover Letters Generated" card and a "Resume Tailoring Activity" chart. `dashboard.png`, `project-overview.md` and Features 15 and 17 show **Jobs This Week** and **Company Research Activity**. | **The design wins.** No feature ever writes tailoring or cover-letter data (progress-tracker, Feature 04 note), and with these labels 15 and 17 wire data without renaming UI. |
| Activity dot colours. The design alternates purple, blue and green with no pattern. The `ui-tokens.md` table names resume, cover-letter and job-found types. Feature 16 says info blue and success green. | **One colour per entry type:** a job search is success green, a company research is info blue (Feature 16). Purple is not used. |
| Feature 14 says "mock data", and the page is seen by a real signed-in user. | **A "Sample data" caption** on each mock section until its data is real. |
| The profile page renders its attention banner inline, and the dashboard needs the same banner. | **Extract a shared component** rather than keeping two copies. |

### Language agreed

- **Mock data**: fixed values from one module, typed exactly as Features 15–17 will
  return real data.
- **Sample data caption**: the visible marker that a section's numbers are not the
  user's.
- **Incomplete profile**: `getProfileCompletion` reports at least one missing required
  field. This is the same rule as the profile page, not the stored `is_complete` flag.
- **Activity entry**: either a job search ("Found N jobs for {title}") or a company
  research ("Researched {company}"), with a relative time.
- **Score band** (in the chart): 50–60, 60–70, 70–80, 80–90 and 90–100%, the five
  buckets Feature 17 names.

## Capabilities

### New Capabilities

- `dashboard`: the signed-in overview page. Covers the incomplete-profile banner, the
  stat cards, recent activity, the three charts, the sample-data marking, and empty
  states.

### Modified Capabilities

None. The profile page's banner moves into a shared component, but the profile spec's
"Completion banner" requirement still holds word for word.

## Impact

**New:**
- `components/dashboard/StatsBar.tsx`, `RecentActivity.tsx` and `AnalyticsCharts.tsx`,
  the three files `architecture.md` already names. A chart is client-rendered, so the
  charts file (or a small part of it) is a client component.
- `components/profile/ProfileAttentionBanner.tsx`.
- `lib/dashboard-mock.ts`, which holds the mock data and its types.

**Modified:**
- `app/(app)/dashboard/page.tsx` (rewritten);
- `app/(app)/profile/page.tsx` (uses the extracted banner);
- `package.json` and the lockfile (`recharts`, `react-is`).

**Unchanged:** the schema, the API routes, PostHog events and the proxy. `/dashboard` is
already protected.

**Docs:**
- `context/ui-registry.md` (via `/imprint`), and `/impeccable document`, because these
  are the first charts;
- `context/library-docs.md` (a recharts section);
- `context/progress-tracker.md`, including the reconciliation above.

### Human gates

- **The click-through needs a signed-in Browser pane.** Signing in is the developer's job.
- **Showing the banner on a complete profile and hiding it on an incomplete one needs
  both states.** The dev profile is one of them. The other is checked by calling the
  shared rule with a staged profile in a scratch harness, not by editing the developer's
  saved profile.

## Non-goals

- **Real stats, activity or chart data** (Features 15, 16 and 17). This includes the
  trend chips' real computation. Feature 15 decides whether they stay.
- **A date-range picker, chart tooltips beyond recharts' default, or drill-down links.**
- **Dark mode.** The app has no dark theme today.
- **New PostHog events or a page-view event.**
- **A test framework.** Verification is `npm run lint`, `npm run build`,
  `openspec validate --all --strict`, and a manual click-through in the Browser pane at
  desktop and phone widths.
