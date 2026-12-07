# Memory — Feature 16 Recent Activity Real Data (add-dashboard-activity)

Last updated: 2026-12-07

## What was built

**OpenSpec change `add-dashboard-activity`**, archived to
`openspec/changes/archive/2026-12-07-add-dashboard-activity/` (design D1–D6). Its two
MODIFIED requirements ("Recent activity", "Sample data is marked") are synced into
`openspec/specs/dashboard/spec.md`.

- **New:** `lib/dashboard-activity.ts`:
  - `buildActivityEntries(runs, research, limit)`, the pure merge;
  - `loadDashboardActivity(insforge, userId)`, two parallel reads returning
    `ActivityEntry[] | null`.
- **Modified:**
  - `app/(app)/dashboard/page.tsx`: a third loader in the `Promise.all`;
  - `components/dashboard/RecentActivity.tsx`: takes `null` (failed state); caption
    removed; "Found N new jobs" copy; entry text `wrap-anywhere`;
  - `lib/dashboard-mock.ts`: `sampleActivity` deleted (only chart samples remain).
- **Docs:**
  - `context/progress-tracker.md`: Feature 16 ticked, decision entry with the review;
  - `context/ui-registry.md`: RecentActivity and Dashboard Page entries;
  - `context/architecture.md`: lib tree.

## Decisions made

- **Completed runs only.** Failed and running searches get no entry.
- **Search entries are timed by `completed_at`**, research entries by the dossier's
  `researchedAt`. `agent_runs` has no `created_at`.
- **"Found N new jobs for {title}"**, because `jobs_found` counts newly saved jobs. Zero
  runs stay listed. The developer chose this over the design's "Found X jobs".
- **Ten newest from each source, merged in code.** There is no paging: the overall ten
  newest are always among them.
- **Both reads tie-break on `id`**, matching the merge's tie-break.
- **Either read failing shows "Activity unavailable"**, never the empty state and never a
  partial list.
- **A researched job with no company reads "Researched Company not provided"**
  (`COMPANY_NOT_PROVIDED`).
- **Re-research keeps one entry per job**, at the newer time. A history would need a
  migration.

## Problems solved

- **The SDK sends a JSON-path order** (`company_research->>researchedAt`,
  `nullsFirst: false`, then `id`) as `.desc.nullslast,id.asc`, and PostgREST accepts it.
  Probed with raw REST and the anon key; a bad column is the 400 control.
- **The two sources store times in different formats:** `completed_at` comes back as
  `…+00:00`, `researchedAt` as `…Z`. Compare parsed times, never strings.
- **`break-words` does not stop a grid item from widening the page.** An unbroken
  100-character title pushed the 375px page to 804px. `wrap-anywhere` lowers the
  min-content width and fixes it.
- **Reading live rows as the signed-in user** without the dev server's logs: a temporary
  `app/api/probe-*/route.ts` returning JSON, fetched from the Browser pane, then deleted.

## Current state

- **Features 1–16 are done; no change is active.**
- **Checks:** lint, tsc, build (`/dashboard` dynamic) and strict validate (7 specs) pass.
- **Harness:** 45 merge/loader cases (eight mutations each caught) and 30 render/page
  cases.
- **Live:** all ten entries equal a `run-raw-sql` merge.
- **Not verified live:** "Company not provided", "Found 0/1 new job(s)" (no such run is
  among the newest ten), the failed and empty states, and a new entry after a search
  (optional task 3.3, archived open).
- **Deferred Minor review findings, carried over:**
  - `/profile` lists every field as missing when the profile read fails;
  - links: `www.`/case variants count as two profiles; `?trk=` and `m.linkedin.com`
    are rejected; a trailing escaped `)` is kept;
  - extract downloads the PDF before the rate-limit check;
  - a string provider error code goes into the error message unchanged;
  - a generation that runs out of tokens logs only "no tool call";
  - uncommented casts in `lib/ai-client.ts`.

## Next session starts with

Feature 17, Analytics Charts with PostHog data. Read the Feature 17 section of
`context/build-plan.md`, then `/opsx-propose` with `/architect`. Things to reconcile:

- **Querying PostHog from the server** needs a personal API key or a query API, not the
  project token. Check the env names and the PostHog skill
  (`.claude/skills/integration-nextjs-app-router`) first.
- **Event names:** `build-plan.md` says `job_found`; check which events the code really
  captures (`job_search_started`, `company_researched`, …) and their properties.
- **The charts are weekday Mon–Sun now**, while the plan says "last 30 days, group by day"
  for Jobs Found. Decide.
- **The jobs table could feed the charts without PostHog.** Surface that as a decision.
- Then delete the last of `lib/dashboard-mock.ts` and the chart captions.

## Open questions

- **A researched job with no company** shows in activity but is not counted in Companies
  Researched (Feature 15). Should the two cards agree?
- **A dossier with `researchedAt` that `parseCompanyDossier` rejects** would be listed and
  counted on the dashboard but show as unresearched on the job page. No code writes one.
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
  - `jsx: true`, and `globalThis.React = await jiti.import("react")`;
  - Next's dynamic-usage signal: `DynamicServerError` from
    `next/dist/client/components/hooks-server-context.js`;
  - copy the runner into the repo root to run it, then delete it;
  - pass Windows paths (`C:\…`) to node, not `/c/…` or `/tmp`.
- **Mutation-check harnesses:** break one rule in a backed-up copy, expect a failure,
  restore.
- **Browser pane:** read styles and text with `javascript_tool`. Reset any emulated
  viewport with preset `desktop`. A `textContent` injection is a fast overflow test;
  reload afterwards.
- **Next 16's build prints no per-route sizes.**
- **Line endings:** `context/`, `AGENTS.md`, `DESIGN.md`, `.impeccable/design.json`, the
  dashboard page and the mock file are CRLF. Edit them with a node script that keeps the
  EOL. `openspec/`, `memory.md` and newer files are LF.
- Never print `.env.local` values. Never commit `backups/` or `.insforge/`.
