# Memory — Feature 14 Dashboard Page (add-dashboard-page)

Last updated: 2026-12-07

## What was built

**OpenSpec change `add-dashboard-page`**, archived to
`openspec/changes/archive/2026-12-07-add-dashboard-page/`. Its main spec is new:
`openspec/specs/dashboard/spec.md` (7 requirements, synced at archive). The archived
`design.md` holds D1–D10.

- **New:**
  - `components/dashboard/StatsBar.tsx`: four stat cards and the trend chip.
  - `components/dashboard/RecentActivity.tsx`: a timeline of at most 10 entries, with an
    empty state linking to `/find-jobs`.
  - `components/dashboard/AnalyticsCharts.tsx` (`"use client"`): three recharts charts,
    each with an sr-only data table and an empty state. It is the only file that imports
    recharts.
  - `components/profile/ProfileAttentionBanner.tsx`: the banner, shared with `/profile`,
    plus `EMPTY_COMPLETION_INPUT`.
  - `lib/dashboard-mock.ts`: TEMPORARY sample data. Each export is deleted by the feature
    that makes its section real (15 stats, 16 activity, 17 charts).
- **Modified:**
  - `app/(app)/dashboard/page.tsx`.
  - `app/(app)/profile/page.tsx` now uses the shared banner.
  - `types/index.ts`: `DashboardStats`, `ActivityEntry`, `ChartPoint`.
  - `package.json`: `recharts` 3.11.1 and `react-is` 19.2.4, both pinned exactly.
- **Docs:** `context/library-docs.md` (recharts section), `context/ui-registry.md`,
  `context/ui-tokens.md`, `DESIGN.md`, `.impeccable/design.json`, and
  `context/progress-tracker.md` (Feature 14 ticked, decision entry at the top).

## Decisions made

- **The design's labels win over `build-plan.md`:** Jobs This Week and Company Research
  Activity.
- **Activity dots:** job search is success green, company research is info blue.
- **A "Sample data" caption** sits on every mock section until its data is real. It never
  goes on the banner.
- **Both pages decide the banner from `getProfileCompletion(...).missingFields`**, never
  from the stored `is_complete` flag.
- **On the dashboard, a failed profile read hides the banner.** The rest of the page
  still renders.

## Problems solved

- **A `try/catch` around `cookies()` swallowed Next's dynamic-usage signal**, which let
  the page be prerendered without the banner. `unstable_rethrow(err)` now runs first in
  the catch.
- **Chart layout:**
  - The bottom row splits at `xl`, not `lg`: at 1024px the five score-band labels overlap.
  - Axis ticks are 11px below `sm`.
  - The chart margin is `left: -12`.
  - The area chart's X axis is padded 16px each side, or "Sun" is clipped.
- **The banner stacks below `sm`.** Side by side, its text was squeezed to ~127px at
  375px. This also changes `/profile` at phone width.
- **`Date.now()` in render fails the React purity lint.** The clock is read in a helper
  outside the component.
- **The review's one Important finding:** the trend chip chose green from the raw value,
  so +0.4 showed a green "0%". The colour and the text now both use the rounded value.

## Current state

- **All 19 tasks are ticked, and the change is archived.** No change is active.
- **Checks:** lint, tsc and build pass, and `openspec validate --all --strict` passes 8
  of 8.
- **Live in the Browser pane** at 375, 1024 and 1440:
  - the layout;
  - chart colours equal the tokens;
  - the empty states;
  - the sr-only tables;
  - a signed-out request is redirected;
  - `/dashboard` and `/profile` agree on the banner (the developer's profile is complete).
- **Not exercised live:** the incomplete-profile banner and the profile-read failure. Both
  were checked by an 8-case jiti harness instead.
- **Deferred Minor review findings (Feature 14):**
  - `/profile` lists every field as missing when the profile read fails, while the
    dashboard hides the banner;
  - `RecentActivity` doesn't sort, so Feature 16 must pass entries newest first.
- **Deferred Minor review findings (call-openrouter-directly):**
  - links: `www.` and non-`www.` forms or different letter case count as two profiles;
    `?trk=` links and `m.linkedin.com` are rejected; a URL ending in an escaped `)` keeps
    it;
  - extract downloads the PDF before the rate-limit check;
  - a string provider error code goes into the error message unchanged;
  - a generation that runs out of tokens logs only "no tool call";
  - type casts without a comment in `lib/ai-client.ts`.

## Next session starts with

Feature 15, Stats Bar with real data. Read the Feature 15 section of
`context/build-plan.md`, then replace `SAMPLE_STATS` and remove the stats Sample data
caption.

**Return `null`, never `Infinity` or `NaN`, when last week has no jobs**, so the trend
chip shows its subtitle.

## Open questions

- **`ECONNRESET` (uncaughtException) in the dev log.** It appears only when a page is torn
  down mid-request (a scripted reload or an aborted fetch), and never on a plain load.
  The guess is the PostHog `/ingest` proxy; reloading `/find-jobs` the same way would
  settle it.
- **Generation with no key has no rate limit.**
- **Does 3.7-flash fit three roles in 3072 tokens?** Only a two-role profile was measured.
- **InsForge is winding down.** Auth, the database and storage still depend on it.
- **Carried over:**
  - does InsForge rotate refresh tokens?
  - are uploaded Stagehand extensions left behind when a run is killed?
  - the load-failed research card has never rendered;
  - another user's job has not been tested live;
  - `ai_usage` retention is unhandled;
  - only four markets are searched, and only Adzuna's first page.

## Testing notes

- **Sign in first.** Signing in is the developer's job; never automate it. Never click
  Save Profile, and never edit the developer's saved profile; stage states in a harness
  instead.
- **Scratchpad jiti harness** (re-create it if the scratchpad was cleared):
  - aliases: `@` → repo, plus `lucide-react`, `react`, `react-dom/server` →
    `server.node.js`, `react/jsx-runtime`;
  - `jsx: true`, and `globalThis.React = await jiti.import("react")`;
  - copy the runner into the repo root to run it, then delete it.
- **Browser pane:** read computed styles with `javascript_tool`, since the tree tool shows
  `aria-hidden` content. Reset any emulated viewport with preset `desktop`.
- **Next 16's build prints no per-route sizes.** Check bundle isolation from the
  client-reference manifests instead.
- **Line endings:** `context/`, `AGENTS.md`, `DESIGN.md`, `.impeccable/design.json` and
  most source files are CRLF. Edit them with node scripts that keep the file's EOL.
  `openspec/`, `memory.md` and the new component files are LF. Never let
  `JSON.stringify` rewrite `design.json`: splice it as text.
- Never print `.env.local` values. Never commit `backups/` or `.insforge/`.
