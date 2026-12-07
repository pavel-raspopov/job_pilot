## Context

See `proposal.md` for the Why and the source reconciliation, and
`specs/dashboard/spec.md` for the requirements. This document covers how they are met.

These facts constrain the approach:

- **The current page** (`app/(app)/dashboard/page.tsx`) is an async server component. It
  reads the session with `createInsforgeServer()` and `auth.getCurrentUser()`, then
  renders one welcome card. `proxy.ts` already protects `/dashboard`, and
  `app/(app)/layout.tsx` provides the Navbar, the Footer and `PostHogIdentify`.
- **The profile page already does the banner's work.** It reads the `profiles` row with
  `select("*")`, maps it through `parseProfileRow`, and passes the result (or an
  all-empty input) to `getProfileCompletion`. It renders the banner inline when
  `missingFields` is non-empty.
- **`formatRelativeDate` in `lib/utils.ts` already gives "Just now / N hours ago /
  Yesterday / N days ago"**, at hour granularity so the server render and hydration
  agree. Activity uses it.
- **`context/architecture.md` names three dashboard components**: `StatsBar`,
  `RecentActivity` and `AnalyticsCharts`.
- **recharts renders on the client only.** Its charts measure the DOM and use hooks.
  The latest release, 3.11.3, is from 2026-11-29. **3.11.1 (2026-11-23)** is the newest
  that is at least two weeks old. Its peers are `react` and `react-dom` 16–19, and
  `react-is`. The only `react-is` in the tree is 16.13.1, nested under `prop-types`.
  No recharts skill is installed, and `context/library-docs.md` has no recharts section.
- **The app has no dark theme.** `app/globals.css` defines light tokens only.

### Files in scope

**New:**
- `components/dashboard/StatsBar.tsx`, `RecentActivity.tsx` and `AnalyticsCharts.tsx`;
- `components/profile/ProfileAttentionBanner.tsx`;
- `lib/dashboard-mock.ts`.

**Modified:**
- `app/(app)/dashboard/page.tsx` (rewritten);
- `app/(app)/profile/page.tsx` (renders the extracted banner; nothing else changes);
- `types/index.ts` (the dashboard data types, D3);
- `package.json` and `package-lock.json`.

**Docs:** `context/library-docs.md` (recharts), `context/ui-registry.md` (`/imprint`), the
design-system doc that `/impeccable document` writes, and `context/progress-tracker.md`.

**Frozen:** one-line type or compile fixes only, and only if a named verify command fails.
No behaviour changes.
- `lib/profile-completion.ts`, `lib/parse-profile.ts` and `lib/utils.ts` (reused, not
  changed);
- `components/profile/CompletionIndicator.tsx`, `ProfileForm.tsx` and `ResumeUpload.tsx`;
- `app/api/**`, `agent/**`, `proxy.ts`, `app/globals.css` (no new tokens are needed,
  per D6), and the schema.

## Goals / Non-Goals

**Goals:**
- Data shapes that Features 15–17 can fill without touching a component. Each later
  feature swaps one import in `page.tsx` for a real query and deletes one caption.
- Recharts loads on the dashboard route only, and only for the charts.

**Non-Goals:**
- A data-fetching layer, caching or Suspense boundaries for the mock data. It is
  synchronous and local.
- A general chart abstraction. There are three charts, written directly.

## Decisions

### D1. Page composition and data loading

`page.tsx` stays an async server component:

1. Read the session with `getCurrentUser()`.
2. If there is a user id, read the profile exactly as the profile page does. If either
   read fails (an `error`, or a thrown error), log it as `[dashboard/page] profile`
   and **skip the banner**. A failed read must never nag a user whose profile may be
   complete, and must never take down the rest of the page (spec: "A profile read
   failure does not break the page").
3. Pass the profile, or the all-empty input, to `getProfileCompletion`, and show the
   banner when `missingFields.length > 0`.
4. Take stats, activity and chart data from `lib/dashboard-mock.ts`, and pass each to
   its component as props.

The all-empty completion input is currently a constant inside the profile page. It moves
next to the banner (D5), so both pages import one copy.

Layout: the standard container `mx-auto max-w-[1440px] px-8 py-8` (and `px-4` below
`sm`, D9), an `sr-only` `<h1>Dashboard</h1>`, then `flex flex-col gap-6`:

1. the banner, if shown;
2. `StatsBar`;
3. `grid gap-6 lg:grid-cols-2`, holding `RecentActivity` and the Company Research card;
4. `grid gap-6 xl:grid-cols-3`, holding Jobs Found Over Time (`xl:col-span-2`) and Match
   Score Distribution. *(Changed from `lg` during apply: at 1024px the one-third card was
   250px wide and the five band labels overlapped. Between `lg` and `xl` both charts are
   full width.)*

That reproduces the design's 2:1 bottom row. The visible "Welcome, {email}" card goes:
the design has no heading row.

**Alternative:** fetch inside each component (async server components). Rejected for
now, because with mock data it only adds indirection. Features 15–17 can move a fetch
into a component if they want to, since the props boundary does not change.

### D2. Three component files, one of them client

- **`StatsBar.tsx`**: a server component. A `<section aria-labelledby>` with an
  `sr-only` `<h2>Stats</h2>`, the Sample data caption (D7), and
  `grid gap-6 sm:grid-cols-2 xl:grid-cols-4` of four Card (surface) stat cards.
- **`RecentActivity.tsx`**: a server component. It calls `formatRelativeDate` during the
  server render, which is safe at hour granularity.
- **`AnalyticsCharts.tsx`**: **`"use client"`**. It exports three named components,
  `ResearchActivityChart`, `JobsFoundChart` and `MatchScoreChart`. The page places them
  in different grid rows, so the file cannot render a single wrapper. Each renders its
  own Card (surface), title, caption, chart, text alternative (D8) and empty state.

Keeping the charts in one client file matches `architecture.md`'s three files, and keeps
recharts out of every other route's bundle. Props are plain arrays of
`{ label, value }`, which serialise across the server/client boundary.

**Alternative:** a server card shell with a client chart leaf for each chart. That means
more files than `architecture.md` lists, and the gain is small, because the card markup
is static either way.

### D3. Data types are the contract for Features 15–17

They go in `types/index.ts`, beside `Profile` and `Job`:

```ts
export type DashboardStats = {
  totalJobs: number;
  totalJobsTrendPct: number | null;   // null → no chip
  avgMatchRate: number | null;        // 0–100, null → "—"
  avgMatchTrendPct: number | null;
  companiesResearched: number;
  jobsThisWeek: number;
};

export type ActivityEntry =
  | { kind: "search"; id: string; jobCount: number; jobTitle: string; at: string }
  | { kind: "research"; id: string; company: string; at: string };

export type ChartPoint = { label: string; value: number };
```

`lib/dashboard-mock.ts` exports `SAMPLE_STATS`, the `sampleActivity(now)` function and
three `ChartPoint[]` constants. The values are the design's: 284 / +12%, 82% / +3%, 35,
28; research 2, 5, 3, 8, 12, 4, 1; jobs 12, 45, 32, 58, 85, 40, 10; bands 5, 15, 45, 85,
35. The activity timestamps are offsets from `now` (10 minutes, 1 hour, 2 hours, 1 day,
1 day + 2 hours), so the relative times stay plausible on any day. The page calls
`sampleActivity(Date.now())` during the server render.

The file's top comment says it is temporary, and names the feature that removes each
export.

### D4. Number presentation

- Totals use `toLocaleString("en-US")`, pinned for the same server/client reason as
  `formatRelativeDate`.
- Avg. Match Rate is `Math.round(n)` followed by `%`, or `—` when null.
- The trend chip is `+{n}%` for a positive trend, using the success wash
  (`bg-success-lightest text-success-darker`). A zero or negative trend uses the neutral
  wash (`bg-surface-secondary text-text-secondary`), followed by "vs last week" in
  `text-xs text-text-muted`. The chip's text carries the sign, so colour is never the
  only signal.
- The subtitles follow the design: "Total researched" and "New this week". The two
  trend cards show the chip line in place of a subtitle.

### D5. The banner, extracted

`components/profile/ProfileAttentionBanner.tsx` is a server component. It moves the
profile page's banner markup out verbatim (Card (surface), `CircleAlert`, title,
sub-copy, missing-field pills), and adds one prop for the right-hand slot:

```tsx
<ProfileAttentionBanner missingFields={…} aside={<CompletionIndicator … />} />   // profile
<ProfileAttentionBanner missingFields={…} aside={<Link href="/profile">Complete Profile</Link>} />  // dashboard
```

The dashboard's link uses the registry's secondary-button classes. The empty-completion
input constant moves into this file as an export. The profile page's rendered HTML must
not change. Task 2 checks this by diffing the banner's `outerHTML` before and after.

The banner is not wrapped in `flex-col` on narrow screens today, and the profile page
has the same layout, so phone-width behaviour is checked on both pages (D9). If the
banner needs a breakpoint, the change lands in the shared component and fixes both.

### D6. Chart colours from tokens

recharts takes colour strings as props, and SVG presentation attributes accept
`var(--…)` in current browsers, so the theme variables are used directly:

| Element | Value |
|---|---|
| Research bars | `fill="var(--color-info)"` (design #61A8FF) |
| Match-score bars | `fill="var(--color-success)"` (#10B981) |
| Jobs line | `stroke="var(--color-accent)"`, `strokeWidth={3}`, `type="monotone"` |
| Jobs area | a `<linearGradient>` from `var(--color-accent)` at 0.2 opacity to 0 |
| Grid | `stroke="var(--color-border)"`, `strokeDasharray="4 4"`, horizontal lines only |
| Axis ticks | `fill: "var(--color-text-muted)"`, `fontSize: 12`, no axis line or tick line |

The ticks use `--color-text-muted` (#99A1AF). `ui-tokens.md`'s chart axis entry says
#9CA3AF, which has no token, and the difference is not visible. The `ui-tokens.md`
"Resume Tailoring Activity" row is renamed to Company Research Activity in the docs task.
Bars get `radius={[4, 4, 0, 0]}`, and the default recharts tooltip is kept. Task 4.4
checks the computed `fill` and `stroke` in the pane, because a wrong variable name fails
silently as black.

Each chart sits in a fixed-height wrapper (`h-64`) containing a `ResponsiveContainer` with
`width="100%" height="100%"` and an `initialDimension`. Without it, the server render has
no size and recharts logs a zero-size warning. The console must be clean on load.

### D7. The "Sample data" caption

The caption reads `Sample data`, in `text-xs font-medium text-text-muted`. It sits on the
right of each card header (`flex items-center justify-between`), and on the right of a
small row above the stat grid.

It is deliberately repeated inline in each place rather than made into a component.
Features 15, 16 and 17 each delete their own occurrence, and the last one leaves nothing
behind.

### D8. Charts' text alternative

The chart's wrapper is `aria-hidden="true"`, and `accessibilityLayer={false}` is set, so
assistive technology does not reach the SVG twice. A `sr-only` `<table>` follows it,
with a `<caption>` (the chart title) and one row per point (label and value). This
satisfies the spec's "readable without the chart" scenario, and Task 4 checks it in the
accessibility tree.

### D9. Layout at phone width

- The page uses `px-4 sm:px-8` instead of the shared `px-8`, because a 375px viewport
  with 32px gutters leaves too little width for a chart. This is a local override, and
  it is recorded in the registry.
- All grids collapse to one column below their breakpoint. The stat grid has two columns
  from `sm` and four from `xl`.
- Category axis ticks are `interval={0}`. At 375px the five band labels ("90-100%") are
  checked for overlap. If they collide, the tick `fontSize` drops to 11 below `sm`,
  rather than any label being hidden.
- Verification is at 375px and at desktop width, with
  `document.documentElement.scrollWidth <= innerWidth`.

### D10. Recent Activity markup

- **Header:** `px-6 py-5 border-b border-border`, with "Recent Activity" in
  `text-base font-semibold` and the caption.
- **List:** `<ol>` in `p-6`.
- **Entry:** `relative flex gap-4 pb-6 last:pb-0`, plus a connector:
  `absolute left-2 top-5 bottom-0 w-px bg-border`, hidden on the last entry.
- **Dot:** a 16px ring (`h-4 w-4 rounded-full`, `bg-success-light` or `bg-info-light`)
  centring an 8px dot (`h-2 w-2 rounded-full`, `bg-success-alt` or `bg-info`), all
  `aria-hidden`.
- **Text:** `text-sm font-medium text-text-primary`, with the time below in a `<time
  dateTime>`, `text-xs text-text-muted`.

The Card (surface) has `p-0` here, a documented override, so the header rule spans the
full width.

The empty state follows the registry's empty-state pattern: a centred `Activity h-6 w-6
text-text-muted` icon, "No activity yet", and a secondary-button link to `/find-jobs`.

## Risks / Trade-offs

- **[Mock numbers on a real user's page]** → The "Sample data" captions (D7), and
  Features 15–17 come next.
- **[recharts adds roughly 100 KB gzipped]** → It is confined to the dashboard's client
  chunk (D2). Task 6 confirms in the build output that other routes' first-load JS did
  not grow.
- **[`react-is` must match React 19]** → Pin `react-is` to `19.2.4`, the installed React
  version, and keep it in step when React is bumped. The note goes in `library-docs.md`.
- **[`var()` in SVG attributes]** → If a browser ignores it, the bars render black. The
  pane check in D6 catches this, and the fallback is `className` with `fill-*` token
  utilities.
- **[The ResponsiveContainer measures late in the hidden pane]** → The browser-pane
  memory says timers are throttled while hidden. Screenshots are taken with the pane
  shown, and a blank chart in a hidden pane is not treated as a bug until it reproduces
  visibly.
- **[Extracting the banner changes the profile page]** → Mitigated by the `outerHTML`
  diff (D5) and a click-through of `/profile`.

## Migration Plan

There is no data migration. Deploy is the usual push. Rollback is a revert of the commit,
since the dependency, components and page are self-contained.
