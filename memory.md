# Memory — Feature 17 Analytics Charts (add-dashboard-charts)

Last updated: 2026-12-07

## What was built

**OpenSpec change `add-dashboard-charts`**, archived to
`openspec/changes/archive/2026-12-07-add-dashboard-charts/` (design D1–D5). Its delta is
synced into `openspec/specs/dashboard/spec.md`: "Stat cards" and "Analytics charts"
modified, "Sample data is marked" removed.

- **New:**
  - `lib/dashboard-jobs.ts`: `loadDashboardJobs` plus the `DashboardJobRow` type. This is
    the paged jobs read, moved verbatim from `lib/dashboard-stats.ts`.
  - `lib/dashboard-charts.ts`: the pure `computeDashboardCharts(rows, now)`.
- **Modified:**
  - `lib/dashboard-stats.ts`: keeps only `computeDashboardStats`; `loadDashboardStats` is
    gone.
  - `app/(app)/dashboard/page.tsx`: one jobs read. `summariseJobs` takes one `Date.now()`
    and computes the stats and the charts.
  - `components/dashboard/AnalyticsCharts.tsx`: range subtitles, a `null` "Chart
    unavailable" state, the unscored footnote, a thinned 30-day axis, and `h-full` cards.
  - `types/index.ts`: `DashboardCharts`.
- **Deleted:** `lib/dashboard-mock.ts`. No sample data is left anywhere.
- **Docs:**
  - `context/progress-tracker.md`: Feature 17 and Phase 5 complete, with a decision entry
    and the review;
  - `context/ui-registry.md`: the Chart card, Chart styling and Dashboard Page entries,
    with the Sample-data caption marked retired;
  - `context/architecture.md`: the lib tree and the Analytics row;
  - `context/code-standards.md`: the claim that PostHog events power the charts is
    corrected.

## Decisions made

- **The charts read the `jobs` table, not PostHog** (the developer's decision). The server
  token cannot query PostHog, and PostHog still holds events for the deduped rows.
- **Five 20-point score bands, 0–19 … 80–100%.** 48 of the 63 scored jobs score below 50.
  Unscored jobs are in no band, and a footnote says how many.
- **The windows are rolling and end today:** Jobs Found covers 30 days and Research 7.
- **Days are UTC.**
- **One read and one clock** feed both the stat cards and the charts, so a failed read
  fails both.
- **Research is counted per job**, not per distinct company.

## Problems solved

- **`react-hooks/purity` rejects `Date.now()` in a component body.** The clock is read in
  the module-level `summariseJobs` helper instead.
- **Jobs Found sits in an `xl:col-span-2` wrapper**, so it did not stretch beside the
  taller Match Score card. `h-full` on the chart card fixed it.
- **recharts 3 tick text:** `.recharts-xAxis .recharts-cartesian-axis-tick-value` matched
  nothing. To measure tick labels, select `svg text` by content.
- **Bar paths appear only after the entry animation.** In the hidden Browser pane, poll
  until `.recharts-bar-rectangle path` exists before reading `fill`.

## Current state

- **All 17 build-plan features are done; no change is active.**
- **Checks:** lint, build (`/dashboard` dynamic) and strict validate (7 specs) pass.
- **Live:** every chart value equals a `run-raw-sql` count.
- **Not verified live:** the unavailable, empty and all-unscored states. These were
  harness only.
- **Not committed:** all Feature 17 work, this `memory.md` included.
- **Deferred Minor review findings, carried over:**
  - `/profile` lists every field as missing when the profile read fails;
  - links: `www.`/case variants count as two profiles; `?trk=` and `m.linkedin.com`
    are rejected; a trailing escaped `)` is kept;
  - extract downloads the PDF before the rate-limit check;
  - a string provider error code goes into the error message unchanged;
  - a generation that runs out of tokens logs only "no tool call";
  - uncommented casts in `lib/ai-client.ts`.

## Next session starts with

Commit Feature 17 if not done (one line, e.g.
`feat(dashboard): draw the charts from the user's own jobs`, staging `memory.md`). The
build plan has nothing left. Ask the developer what is next: the deferred Minors, the open
questions below, or new scope (a new `/opsx-explore`).

## Open questions

- **A timestamp with no zone offset** would be parsed in the server's local time by
  `Date.parse`. Nothing stores one today.
- **A researched job with no company** shows in activity but is not counted in Companies
  Researched (Feature 15). Should the two cards agree?
- **A dossier with `researchedAt` that `parseCompanyDossier` rejects** would be counted on
  the dashboard but show as unresearched on the job page. No code writes one.
- **`ECONNRESET` (uncaughtException) in the dev log** appears only when a page is torn
  down mid-request. The guess is the PostHog `/ingest` proxy.
- **Generation with no key has no rate limit.**
- **Does 3.7-flash fit three roles in 3072 tokens?**
- **InsForge is winding down.** Auth, the database and storage still depend on it.
- **Carried over:**
  - refresh-token rotation;
  - leftover Stagehand extensions;
  - the load-failed research card has never rendered;
  - another user's job is untested live;
  - `ai_usage` retention is unhandled;
  - only four markets and Adzuna's first page are searched.

## Testing notes

- **Sign in first.** Signing in is the developer's job; never automate it. Never click
  Save Profile, and never edit the developer's saved profile; stage states in a harness.
- **Another session's dev server may already be on :3000** from this folder. Open it with
  `preview_start` `url: http://localhost:3000/dashboard`; it is already signed in, and it
  hot-reloads this folder's edits. Its logs are not readable from here.
- **Scratchpad jiti harness** (re-create it if the scratchpad was cleared):
  - aliases: `@` → repo; `react-dom/server` → `<repo>/node_modules/react-dom/server.node.js`
    by path; `@/lib/insforge-server` → a fake module reading `globalThis.__fake`;
  - `jsx: true`, `moduleCache: false`, and `globalThis.React = await jiti.import("react")`;
  - Next's dynamic-usage signal: `DynamicServerError` from
    `next/dist/client/components/hooks-server-context.js`;
  - copy the runner into the repo root as `.h-run.mjs` to run it, then delete it;
  - pass Windows paths (`C:\…`) to node, not `/c/…` or `/tmp`.
  - Fake SDK chains are easiest as a `Proxy` whose `then` resolves per table and select.
- **Mutation-check harnesses:** write a broken `.mut-<file>` copy beside the original, run
  the suite against it, expect a failure, and delete it. Survivors that only write array
  properties or are caught by a later guard are equivalent mutants; record them as such.
- **Timezone tests:** run the suite under `TZ=UTC`, `Europe/Minsk`, `Pacific/Auckland` and
  `America/Los_Angeles`. The Browser pane's browser runs at UTC+3.
- **Browser pane:** read styles and text with `javascript_tool`. Wait with a
  `MessageChannel` loop, since timers are throttled. Reset any emulated viewport with
  preset `desktop`.
- **Next 16's build prints no per-route sizes.**
- **Line endings:** `context/`, `AGENTS.md`, `DESIGN.md`, `.impeccable/design.json`,
  `types/index.ts` and the dashboard page are CRLF. Edit them with a node script that
  keeps the EOL. `openspec/`, `memory.md`, `lib/dashboard-*.ts` and `AnalyticsCharts.tsx`
  are LF.
- Never print `.env.local` values. Never commit `backups/` or `.insforge/`.
