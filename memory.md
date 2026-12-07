# Memory — Feature 15 Stats Bar Real Data (add-dashboard-stats)

Last updated: 2026-12-07

## What was built

**OpenSpec change `add-dashboard-stats`**, archived to
`openspec/changes/archive/2026-12-07-add-dashboard-stats/` (design D1–D6). Its two
MODIFIED requirements ("Stat cards", "Sample data is marked") are synced into
`openspec/specs/dashboard/spec.md`.

- **New:** `lib/dashboard-stats.ts`:
  - `computeDashboardStats(rows, now)`, the pure maths;
  - `loadDashboardStats(insforge, userId)`, a paged `jobs` read that returns
    `DashboardStats | null`.
- **Modified:**
  - `app/(app)/dashboard/page.tsx`: `loadSession()` once, then the profile and stats
    loaders run with `Promise.all`;
  - `components/dashboard/StatsBar.tsx`: takes `null` (failed state); caption removed;
    symmetric chip rounding; Jobs This Week subtitle "Last 7 days";
  - `types/index.ts`: `avgMatchTrendPct` renamed to `avgMatchTrendPoints`;
  - `lib/dashboard-mock.ts`: `SAMPLE_STATS` deleted.
- **Docs:** `context/progress-tracker.md` (Feature 15 ticked, decision entry),
  `context/ui-registry.md` (StatsBar and Dashboard Page entries),
  `context/architecture.md` (lib tree).

## Decisions made

- **Companies Researched counts distinct companies** (trimmed, lowercased), not
  researched jobs.
- **Total Jobs trend is growth of the total** against the total 7 days ago, `null` when
  that was 0.
- **Avg. Match Rate trend is in percentage points**, `null` when no job found by then was
  scored. The chip still shows "%".
- **"This week" is the rolling `now − 7 days` on `found_at`.** A job exactly at the
  boundary counts as "a week ago".
- **Computed in code, not SQL.** No migration or RPC.
- **The research flag is selected as the JSON path**
  `researched_at:company_research->>researchedAt`, so the dossier never leaves the DB.
- **A failed read shows "—" on every card and "Stats unavailable"**, never zeros.

## Problems solved

- **Paging is against the exact count** and advances by rows received, so the server's
  row cap (unknown) can't silently cut the read short.
- **The review's paging bug:** a search saving jobs mid-read can push an existing row
  onto the next page (ids are random UUIDs). Stopping at `count` then missed one job
  whenever the count was an exact multiple of the page served (2000 at a 1000 cap read
  1999). Now the read stops early only when every row was unique, else it reads to an
  empty page. Fewer unique rows than the count is a failure.
- **`Math.round(-2.5)` is -2.** The chip now rounds the magnitude.
- **The SDK can't be imported by plain Node** (`@insforge/shared-schemas` has no
  exports). A raw probe goes to `${NEXT_PUBLIC_INSFORGE_URL}/api/database/records/<table>`
  with the anon key, `Prefer: count=exact` and a `Range` header.

## Current state

- **Features 1–15 are done; no change is active.**
- **Checks:** lint, tsc, build (`/dashboard` dynamic) and strict validate (7/7) pass.
- **Live:** 73 / 25% (−3%) / 14 / 18 (+33%) equal a `run-raw-sql` count.
- **Harness:** 30 loader/compute cases and 21 render/page cases pass.
- **Not verified live:** the failed and zero-job states (harness only), and the cards
  moving after a search (optional task 3.3, archived open).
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

Feature 16, Recent Activity with real data. Read the Feature 16 section of
`context/build-plan.md`, then replace `sampleActivity` and remove the activity Sample
data caption.

- **Sort entries newest first in the loader:** `RecentActivity` does not sort.
- **Use `jobs.found_at` / research `researchedAt`, not `created_at`**, for job and
  research times; check what `agent_runs` actually has.
- **Reuse the dashboard pattern:** each loader takes the shared `Session`, has its own
  try/catch with `unstable_rethrow(err)` first, and returns `null` on failure.

## Open questions

- **A dossier with `researchedAt` that `parseCompanyDossier` rejects** would count as
  researched on the dashboard but show as unresearched on the job page. No code writes
  one.
- **InsForge's PostgREST row cap** is unmeasured; the stats read doesn't depend on it.
- **`ECONNRESET` (uncaughtException) in the dev log.** It appears only when a page is torn
  down mid-request, never on a plain load. The guess is the PostHog `/ingest` proxy.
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
- **Another session's dev server may already be on :3000** from this folder.
  `preview_start` by name then fails; `preview_start` with
  `url: http://localhost:3000/dashboard` works and is already signed in.
- **Scratchpad jiti harness** (re-create it if the scratchpad was cleared):
  - aliases: `@` → repo; `react-dom/server` → `<repo>/node_modules/react-dom/server.node.js`
    by path (`require.resolve` hits the exports map); `@/lib/insforge-server` → a fake
    module to stage sessions, profiles and jobs;
  - `jsx: true`, and `globalThis.React = await jiti.import("react")`;
  - Next's dynamic-usage signal: `DynamicServerError` from
    `next/dist/client/components/hooks-server-context.js`;
  - copy the runner into the repo root to run it, then delete it.
- **Browser pane:** read computed styles and text with `javascript_tool`, since the tree
  tool shows `aria-hidden` content. Reset any emulated viewport with preset `desktop`.
- **Next 16's build prints no per-route sizes.** Check bundle isolation from the
  client-reference manifests instead.
- **Line endings:** `context/`, `AGENTS.md`, `DESIGN.md`, `.impeccable/design.json` and
  most source files are CRLF. Edit them with a node script that keeps the file's EOL.
  `openspec/`, `memory.md` and newer files are LF. Never let `JSON.stringify` rewrite
  `design.json`: splice it as text.
- Never print `.env.local` values. Never commit `backups/` or `.insforge/`.
