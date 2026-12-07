# Progress Tracker

Update this file after every completed feature. Any AI agent reading this should immediately know what is done, what is in progress, and what is next.

---

## Current Status

**Phase:** Phase 5 — Dashboard (complete)
**Last completed:** Pre-portfolio hardening (whole-project review, 2026-12-07)
**Next:** All 17 build-plan features are done and the review's findings are fixed. Remaining: decide how the portfolio shows the app running (live deploy vs screenshots/video), then GitHub repo metadata.

---

## Progress

### Phase 1 — Foundation

- [x] 01 Homepage
- [x] 02 Auth
- [x] 03 PostHog Initialization
- [x] 04 Database Schema

### Phase 2 — Profile Page

- [x] 05 Profile Page — Full UI
- [x] 06 Profile Save Logic
- [x] 07 AI Profile Extraction from Resume
- [x] 08 Resume PDF Generation from Profile

### Phase 3 — Find Jobs Page

- [x] 09 Find Jobs Page — Full UI
- [x] 10 Adzuna Job Discovery
- [x] 11 Filter + Sort + Pagination

### Phase 4 — Job Details Page

- [x] 12 Job Details Page — Full UI
- [x] 13 Company Research Agent

### Phase 5 — Dashboard

- [x] 14 Dashboard Page — Full UI
- [x] 15 Stats Bar — Real Data
- [x] 16 Recent Activity — Real Data
- [x] 17 Analytics Charts — PostHog Data (built from the `jobs` table instead)

---

## Decisions Made During Build

- **Pre-portfolio hardening (2026-12-07).** A whole-project adversarial review (five
  parallel reviewers, one per feature group) found 1 Critical, ~14 Important and ~30
  Minor issues; all are fixed except where noted. Migration `006_harden_pre_portfolio.sql`.
  - **Critical — OAuth PKCE.** `signInWithOAuthAction` discarded the SDK's
    `codeVerifier`, so the callback fell back to `sessionStorage` — one store per Node 26
    process, absent on Node ≤24. Concurrent sign-ins overwrote each other, a deploy on an
    LTS runtime could sign no one in, and a code was not bound to the browser that started
    the flow. The verifier now rides in an httpOnly cookie (`lib/auth-flow.ts`); a
    callback without it is refused (`/login?error=expired`). Production refuses to
    start sign-in without `NEXT_PUBLIC_APP_URL` (the header fallback was steerable).
    `/login?error=` takes codes only; protected-route redirects carry a validated `next`.
  - **Rate limits are reserved, not checked-then-recorded** on extract, generate and find
    (50 parallel requests used to pass a limit of 10). Research fails closed when
    `ai_usage` errors. Generate is limited even without a model key.
  - **Deadlines.** Every model call's timeout is derived from the route's remaining
    `maxDuration`; two sequential 120 s calls under `maxDuration = 120` could get the
    function killed with no JSON error and an `agent_runs` row stuck `running`.
  - **Research:** per-job lock (`jobs.research_started_at`, 409 to the loser), save checks
    a row changed, non-JSON responses get honest copy, hydration-safe date, optional
    `BROWSERBASE_EXTENSION_ID` to stop per-session extension uploads.
  - **Profile:** `profile_completed` once per user via `profiles.completion_tracked_at`
    (guarded update); a failed profile read shows an error card instead of an empty,
    saveable form (that path could wipe a profile); save/upload can no longer stick on
    "Saving…"; field-level `aria-invalid` errors; remove-role; integer years; http(s)-only
    profile URLs; LinkedIn links canonicalised (`www.`/`m.`/case/`?trk=`/`)`).
  - **Database:** `ai_usage` pruned past 7 days by trigger; jobs/agent_logs policies
    require referenced runs/jobs to be the caller's own; a RESTRICTIVE storage policy pins
    `resumes` objects to the caller's `{userId}/` prefix.
  - **Dashboard:** one "researched" predicate (a dossier `parseCompanyDossier` accepts)
    for stats, activity and charts. Companies Researched still counts distinct companies,
    per `openspec/specs/dashboard/spec.md`.
  - **UI:** mobile nav menu; section-prefix active state; PostHog identify sends the user
    id only (no email); proxy skips `/ingest` and images (refresh race); `text-muted`
    and `error` darkened to WCAG AA; the fabricated homepage testimonial replaced by a
    "How it works" section; dead Terms/Privacy links removed. The homepage's
    `agent-log.png` mock-up advertised features that do not exist (resume tailoring,
    cover letters), so it is replaced by `research-dossier.png`, a real dossier
    screenshot cropped above the profile-specific sections.
  - **Repo for portfolio:** generated skill trees and `memory.md` are untracked;
    `.agents/**` is `linguist-vendored`; the README credits the JavaScript Mastery
    course for the brief, the mock-ups and the homepage artwork.
  - **InsForge platform findings, both measured.** (1) DDL run through `run-raw-sql` does
    NOT reload the API's schema cache, and `NOTIFY pgrst` does not reach it; apply schema
    changes through the migrations API (`insforge db migrations up`, or POST
    `/api/database/migrations`), which reloads it. 006 is recorded there as
    `20261207000006`. (2) The records API rejects **any** `or=` filter on a PATCH with
    42703 "column … does not exist", even for long-standing columns; GET with the same
    filter works. Never use `.or()` on an update — split it into separate conditional updates.
  - **Verified:** lint, `tsc`, build; live: dashboard numbers equal SQL, `?q=%00` lists
    jobs, research lock returns 409 with `ai_usage` unchanged (37 → 37), forged callback
    → `expired` with session intact, `next=` on protected redirects, `safeReturnPath`
    against 11 redirect tricks, mobile menu at 375 px, login error codes. **Not verified
    live:** a real OAuth sign-in with the new cookie (needs the developer), parallel-burst
    rate limits and deadline fallbacks (would spend credit), profile save paths (the
    developer's live profile is not to be edited), the null-salary dash (no such row).

- **Feature 17 Analytics Charts (2026-12-07).** The three dashboard charts show the
  signed-in user's own jobs, computed by the pure `computeDashboardCharts(rows, now)` in
  `lib/dashboard-charts.ts` from **the same read as the stat cards**: the paged read moved
  verbatim from `lib/dashboard-stats.ts` to `loadDashboardJobs` in `lib/dashboard-jobs.ts`,
  and the page takes one `Date.now()` for both computations. `lib/dashboard-mock.ts` and
  the last three "Sample data" captions are gone. No migration. OpenSpec change
  `add-dashboard-charts`; its `design.md` holds D1–D5.

  - **`/architect` resolutions (developer-approved):**
    - **The `jobs` table, not PostHog.** The server's project token cannot query PostHog,
      PostHog still holds `job_found` events for the 10 duplicates migration `005`
      removed, and captures are fire-and-forget. Jobs count by `found_at`, research by
      the dossier's `researchedAt` (per job, so re-research moves it to the newer day).
    - **Five 20-point bands, 0–19 … 80–100%**, not the plan's 50–60 … 90–100%: 48 of the
      63 scored jobs score below 50. Unscored jobs are in no band; a muted "N unscored jobs
      not shown." line says how many.
    - **The plan's windows**: Jobs Found the 30 days ending today, Research the 7 days ending
      today, both rolling, oldest first. Subtitles "Last 30 days", "Last 7 days", "All time"
      take the caption's slot.
    - **UTC calendar days.** A server render has no timezone; an hour after midnight in
      UTC+3 counts on the day before.
    - **One shared read**, so cards and charts cannot disagree, and a failed read fails
      both: dashes plus "Chart unavailable. Try reloading the page." on all three charts.
  - **Changed during apply:**
    - `react-hooks/purity` rejects `Date.now()` in a component body, so the page's
      `summariseJobs` helper reads the clock outside render.
    - The unscored line made Match Score 28px taller than Jobs Found, which sits in a
      `col-span` wrapper and did not stretch; chart cards are now `h-full`.
    - The 30-day axis uses `interval="preserveStartEnd"` `minTickGap={12}`: 5 labels at
      375px, 15 at 1024 and 1440, no overlap or clipping measured; the weekly fallback was
      not needed.
    - `context/code-standards.md` said `job_found` / `company_researched` power the charts;
      corrected, so nobody rebuilds the PostHog path.
  - **Verified:** tsc, lint and build (`/dashboard` dynamic) pass. Scratchpad `jiti`
    harness: 16 paging cases re-run against the moved read (7 of 8 mutations caught; the
    survivor, no array check, is equivalent: a non-array throws into the catch and still
    returns `null`); 20 chart cases, passing under TZ UTC, Europe/Minsk, Pacific/Auckland
    and America/Los_Angeles (10 of 12 mutations caught; the two survivors write to
    `values[-1]` / `values[NaN]`, array properties `.map` never reads, so equivalent);
    22 render/page cases (9 of 9 mutations caught). Live in the Browser pane, 6 seconds
    after a `run-raw-sql` count: 30 days (18 today, 0 elsewhere), 7 days (1 today, labels
    Tue…Mon), bands 37 / 9 / 5 / 11 / 1, 10 unscored all equal; stat cards unchanged
    (73 / 25% / 14 / 18); computed fills equal `--color-info`, `--color-success`,
    `--color-accent`; no "Sample data"; no overflow at 375 or 1440.
  - **Not verified live:** the unavailable, empty and all-unscored states (harness only),
    and a month or year boundary (harness only).
  - **Review:** `/feature-review` found 0 Critical, 0 Important, 1 Minor. The Minor is
    deliberate scope: the `code-standards.md` correction above was not in the design's
    file list. Attacked and held: hydration with the browser at UTC+3 (labels are server
    props, no console errors); the moved read's paging (re-run, mutation-checked); cards
    and charts disagreeing mid-search (one read, one clock); a failed read shown as empty
    (harness, 3 unavailable charts plus dashes); the single-caller rule (same precedent as
    `dashboard-stats` / `dashboard-activity`).
  - **Open question:** a timestamp with no zone offset (`2026-12-07T23:30:00`) is parsed
    by `Date.parse` in the server's local time. `found_at` is `timestamptz` and
    `researchedAt` comes from `toISOString()`, so no stored value has that shape today.

- **Feature 16 Recent Activity (2026-12-07).** The Recent Activity card lists the signed-in
  user's ten newest completed searches and researched jobs, merged newest first, read by
  `lib/dashboard-activity.ts`. It makes two parallel reads, each ordered in the database
  and capped at 10, then runs a pure `buildActivityEntries(runs, research, limit)`.
  `sampleActivity` and the activity Sample data caption are gone; only the three charts
  keep sample data. No migration. OpenSpec change `add-dashboard-activity`; its
  `design.md` holds D1–D6.

  - **`/architect` resolutions:**
    - **`agent_runs` has no `created_at`.** Search entries are timed by `completed_at`;
      research entries by the dossier's `researchedAt`.
    - **Completed runs only.** Failed and running searches get no entry: the card keeps its
      two dot colours. Live: 13 completed, 5 failed.
    - **"Found N new jobs for {title}"**, not the design's "Found X jobs". `jobs_found`
      counts newly saved jobs, so a re-search records 0 (4 of 13 runs). Zero runs stay
      listed.
    - **Ten entries**, the cap `RecentActivity` already had.
  - **Ten newest from each source is enough**: the overall ten newest are always among
    them, so there is no paging. Research is ordered by the JSON path
    `company_research->>researchedAt` with `nullsFirst: false` (probed: the SDK
    serialises it to `.desc.nullslast` and PostgREST accepts it). Times are compared
    parsed: `completed_at` comes back as `…+00:00` and `researchedAt` as `…Z`.
  - **Either read failing fails the card**: "Activity unavailable. Try reloading the
    page.", with no Find Jobs link, never the empty state. Malformed rows (no time, a blank
    title, a `jobs_found` that is not a non-negative integer) are dropped.
  - **Re-research keeps one entry per job**, at the newer time; a history would need a
    migration.
  - **Verified:** tsc, lint and build (`/dashboard` dynamic) pass. A scratchpad `jiti`
    harness ran 45 merge/loader cases; eight mutations of the module (no tie-break,
    negative counts, either error ignored, no rethrow, oldest first, no-company rows
    dropped, no `id` tie-break) each failed it. A further 30 render/page cases covered entries, singular, zero, empty and failed states,
    no session, and an activity or jobs failure leaving the banner alone. Live in the
    Browser pane: all ten entries (sentence, order, `dateTime`) equal a `run-raw-sql`
    merge taken in the same minute; dots success/info; charts keep their 3 captions; no
    overflow at 375 or 1440.
  - **Review:** `/feature-review` found one Important and two Minors, all fixed:
    - **Research on a job with no company was dropped** (Important). The first design
      treated a blank company as malformed, but research supports such jobs and Adzuna
      saves a missing employer as `null`. The entry now reads "Researched Company not
      provided" (`COMPANY_NOT_PROVIDED`, as Find Jobs and the job page show it).
    - **A 100-character title with no spaces widened the phone layout to 804px.** The fix
      is `wrap-anywhere`, not `break-words`: the card is a grid item, which grows to its
      content's min-content width, and only `overflow-wrap: anywhere` lowers that. Live:
      a 99-character title and a 120-character company stay inside a 375px page.
    - **Equal times at the ten-row cutoff could fetch different rows per render.** Both
      reads now also order by `id`, matching the merge's tie-break; the two-key order
      was probed against PostgREST.
  - **Not verified live:** "Researched Company not provided" (no such job is researched;
    harness only), the "Found 0 new jobs" and singular wording (no zero or one-job
    run is among the user's ten newest; harness only), the failed and empty states
    (harness only), and a new entry appearing after a search (optional task 3.3, not run).

- **Feature 15 Stats Bar (2026-12-07).** The four stat cards show the signed-in user's
  own numbers, read by `lib/dashboard-stats.ts`: a paged read of `id, match_score,
  found_at, company` and `researched_at:company_research->>researchedAt` (the dossier never
  leaves the database), then a pure `computeDashboardStats(rows, now)`. `SAMPLE_STATS` and
  the stats Sample data caption are gone. No migration. OpenSpec change
  `add-dashboard-stats`; its `design.md` holds D1–D6.

  - **`/architect` resolutions:**
    - **Companies Researched counts distinct companies** (trimmed, case-insensitive), not
      researched jobs as `build-plan.md` said: the label wins. Live: 15 jobs, 14 companies.
    - **Total Jobs trend is growth of the total** against the total 7 days ago, `null`
      ("All time") when that was 0. A week-on-week count would repeat Jobs This Week.
    - **Avg. Match Rate trend is in percentage points** (`avgMatchTrendPoints`, renamed
      from `…Pct`), still rendered "+3%" as the design shows. `null` when no job found
      by then was scored.
    - **"This week" is the rolling `now − 7 days` on `found_at`**; a job at exactly the
      boundary belongs to "a week ago". The subtitle reads "Last 7 days".
    - **Computed in code, not SQL.** No RPC or migration on a backend that is winding down.
  - **Paging is against the exact count**, advancing by rows actually received, so the
    read is complete whatever PostgREST's row cap is (unknown; one account cannot reach
    it). No count with rows, fewer unique rows than the count, or 50 requests ends the
    read as a failure.
  - **A failed read renders `—` on every card and "Stats unavailable"**, never zeros. The
    page now reads the session once and runs the profile and stats loaders with
    `Promise.all`; each keeps its own catch with `unstable_rethrow(err)` first.
  - **Verified:** lint, tsc, build (`/dashboard` dynamic) and strict validate pass. A
    scratchpad `jiti` harness ran 30 computation/loader cases (each rule with a broken
    control; fake clients capping pages at 1000 and 300; no count; early empty page; insert
    and delete mid-read; error; throw; Next signal rethrown) and 21 render/page cases
    (zero, real and failed states; chip rounding; session error and throw; jobs error
    leaving the banner alone).
    Live in the Browser pane: 73 / 25% / 14 / 18 with +33% and -3% equal a `run-raw-sql`
    count taken in the same second (the points trend is -2.5007, so -3 is correct);
    activity and charts keep their 4 captions; no overflow at 375 or 1440.
  - **Review:** `/feature-review` found four Minors, all fixed:
    - A search saving jobs during a multi-page read could push an existing row onto the
      next page, read twice, and the read stopped at `count` rows received, one job short
      (2000 rows at a 1000 cap read 1999, 900 at a 300 cap read 899; reproduced against a
      copy of the old rule). The read now stops early only when every row was unique.
    - The trend chip rounded halves unevenly (`Math.round(-2.5)` is -2, +2.5 is +3). It
      now rounds the magnitude: -2.5 reads "-3%".
    - A cast in the row parser became a local `isRecord` guard, like every sibling parser.
    - The ui-registry Dashboard Page entry now describes the session read and both loaders.
  - **Not verified live:** the failed and zero-job states (harness only), and the cards
    moving after a search (optional task 3.3, not run).
- **Feature 14 Dashboard Page (2026-12-07).** `/dashboard` now renders the attention
  banner, four stat cards, Recent Activity and three recharts charts. Everything but the
  banner is sample data from `lib/dashboard-mock.ts` (deleted section by section in
  Features 15–17), typed as `DashboardStats`, `ActivityEntry` and `ChartPoint` in
  `types/index.ts`. OpenSpec change `add-dashboard-page`.

  - **`/architect` resolutions:**
    - The design's labels win over `build-plan.md`: **Jobs This Week** (not Cover Letters
      Generated) and **Company Research Activity** (not Resume Tailoring Activity). No
      feature writes tailoring or cover-letter data.
    - Activity dots: one colour per entry type. A job search is success green, a company
      research is info blue. The design's purple is not used.
    - Every mock section carries a "Sample data" caption until its data is real.
    - The banner was extracted to `components/profile/ProfileAttentionBanner.tsx`, shared
      with `/profile`. Both pages decide from `getProfileCompletion(...).missingFields`,
      never the stored `is_complete` flag.
  - **recharts 3.11.1** (pinned exactly, plus `react-is` 19.2.4) is imported only by
    `components/dashboard/AnalyticsCharts.tsx` (`"use client"`). The client-reference
    manifests show its 442 KB chunk referenced by `/dashboard` alone.
  - **Changed during apply:**
    - The bottom row splits at `xl`, not `lg`: at 1024px the five score-band labels overlap.
    - Axis ticks are 11px below `sm`. Chart margin `left: -12` (−16 clips "100"); the area
      chart's X axis needs `padding` 16 each side or "Sun" is clipped.
    - The banner stacks below `sm` (side by side it squeezed the text to ~127px at 375px).
      This also changes `/profile` at phone width.
    - The page container is `px-4 sm:px-8`, a dashboard-only override.
    - The trend chip is `rounded-sm` (ui-rules Badges), not a pill.
    - The build exposed the profile-read `catch` swallowing `cookies()`'s
      dynamic-usage signal, which would let the page prerender without the banner.
      `unstable_rethrow(err)` now runs first in the catch.
  - **Review:** `/feature-review` found the trend chip picking its colour from the raw
    value and its text from the rounded one, so +0.4 showed a green "0%". Both now come
    from the rounded value (7-case render check, with the old logic failing the 0.4 case).
    Two Minors were left: `/profile` lists every field when the profile read fails while
    the dashboard hides the banner, and Recent Activity relies on its caller for order.
  - **Verified:** lint, tsc, build and strict validate pass. In the Browser pane at 375,
    1024 and 1440: layout, computed chart colours equal the tokens, empty states, the
    sr-only tables, and the developer's real profile giving the same banner state on
    either page.
  - **Not verified live:** the incomplete-profile banner and the profile-read failure
    path. The developer's saved profile is not edited, so both were checked by an
    8-case scratchpad `jiti` harness through the page's own decision (complete, missing
    phone, no row, db error, auth error, query throw, client throw, Next signal
    rethrown), each with a failing control.
  - **Observation:** the dev server logged `ECONNRESET` during scripted reloads in the
    pane; plain navigation never reproduced it.
- **Model calls go straight to OpenRouter (2026-12-07).** InsForge paused the original
  project and refused to restore it ("winding down"). The data moved to `job-pilot-2`
  from the `backups/` dump, but the new project's AI gateway rejected every call
  (`AI_INVALID_API_KEY` on InsForge's own managed credential), so every AI feature was
  down. OpenSpec change `call-openrouter-directly`; its `design.md` holds every measurement.

  - **Adapter:** `lib/insforge-ai.ts` became `lib/ai-client.ts`, a `fetch` adapter that
    keeps `createAiClient().ai.chat.completions.create` and camelCase params. It always
    sends `provider: { data_collection: "deny" }`, and throws `AiProviderError(statusCode,
    code)` whose message never carries the key or provider text. The server-only
    `OPENROUTER_API_KEY` lives in `.env.local` and is read by `openRouterEnv()`. Each route
    checks it before `checkAiRateLimit`, so a missing key charges nothing: extraction and
    research refuse, generation renders stored text, and search saves jobs unscored.
  - **Models:** `gemini-2.5-flash` is retired on OpenRouter (404).
    - Extraction and research synthesis use `gemini-3.5-flash-lite`, at the same price per
      token.
    - Generation uses `gemini-3.7-flash`, about $0.005 per resume, with its output cap raised
      1024 → 3072. It was the only tier tried that keeps the current role in the present
      tense; non-reasoning models wrote one tense for every role whatever the prompt said.
    - Probe, matcher and browsing stay on `gemini-2.5-flash-lite`.
  - **Extraction 8/8 needed two fixes beyond the swap:** a prompt line asking for every
    skill (16–27 of ~60 without it), and `lib/pdf-links.ts`, which reads LinkedIn and
    GitHub from the PDF's link annotations, since the CV prints only the label. The PDF is
    sent inline as a base64 data URL: OpenRouter's Chat Completions takes no plain URL.
  - **Review:** `/feature-review` found that the first link parser was quadratic. 200 KB of
    crafted `/URI(` entries blocked the event loop for 11 s, and a 583-byte stream that
    inflated to them blocked it for 27 s. An odd-length UTF-16 string threw after a paid
    extraction. Failed inflations were uncounted. Replacing the model's LinkedIn could save
    a referee's profile. All four were fixed with capped loops, the try, and fill-or-same-
    profile only; the worst 5 MB input now takes 49 ms. Nine Minors are deferred, listed in
    `memory.md`.
  - **Verified live:**
    - Search: 8 of 8 scored.
    - Research: dossier on the first synthesis attempt.
    - Generation: correct tenses.
    - Extraction: both links filled.
    - Each action added exactly one `ai_usage` row.
    - Missing-key run: +0 for extraction, research and generation.
    - Lint, tsc, build and strict validate all pass.
- **Feature 13 Company Research Agent (2026-10-23).** Research Company on
  `/find-jobs/[id]` calls `POST /api/agent/research`. That opens one Browserbase session
  through Stagehand 4.2.0 (pinned exactly), finds and reads the company's own site, and
  writes a dossier to `jobs.company_research`: 9 fields from the model, plus
  `postedByRecruiter` and `researchedAt` set by code. No migration. Allowance
  `agent_research`: 15 per rolling 24 h. Event `company_researched`. OpenSpec change
  `add-company-research-agent`; its `design.md` holds every measurement.

  - **Model path:** Stagehand v4 has no `baseURL`, so its `model: { generate }` callback
    runs every browser-side model call through the InsForge gateway (`lib/stagehand.ts`).
    No OpenAI or OpenRouter key; a free Google AI Studio key was rejected, because its
    terms forbid personal data and require paid tiers for EEA apps. Browsing uses
    `gemini-2.5-flash-lite`; synthesis uses `gemini-2.5-flash` at temperature 0.4 with
    2,048 tokens. 800 tokens cut off 5 of 6 replies.
  - **Sources reconciled in `/architect`:**
    - The build plan's "follow the Adzuna redirect" never leaves `adzuna.com` (0 of 14), so
      it was dropped. Browserbase Search runs first, then a guessed domain, each behind an
      in-browser ownership check. Live: 21 of 24 sites correct, against 13 for the guess
      alone.
    - Links are picked in code from the homepage's anchors, never by the model; the model
      once failed a whole extract on one bad pick.
    - The dossier gained `postedByRecruiter` and `researchedAt`. About 24 of 55 saved
      jobs come from staffing firms that hide the employer.
    - `agent_logs` stays unwritten: its `run_id` points at search runs. Outcomes are
      logged as counts.
  - **Grounding is enforced in code where prompts were measured to fail.** The tech stack
    keeps only whole-word matches from the research or posting; flash copied the matched
    skills on 2 of 2 runs. For a staffing firm, the homepage research is withheld from
    synthesis, culture is filtered, and the overview is guaranteed to say the employer is
    undisclosed. Navigation waits for `load`: roberthalf.com had 20 characters of text at
    DOMContentLoaded.
  - **Time budget:** browsing stops at 75 s and synthesis ends by 115 s, within
    `maxDuration = 120`. The session's `api_timeout` is 120 and closes are bounded at 5 s.
    Five live runs took 32.8–80.6 s.
  - **Found live and fixed (developer-approved):**
    - **`proxy.ts` never refreshed sessions for `/api`.** A token expired mid-run and the
      synthesis got a 401 after the run was charged, and every AI route had the same
      latent bug. The proxy now refreshes for `/api` with a 180 s leeway and builds its
      response after the refresh. Next copies request headers when the response is built,
      which was proved in a Node check.
    - **Upstream OpenRouter 429s come in bursts**, with recovery around 10–20 s. The bridge
      now backs off 2.5, 5 and then 10 s within the deadline.
  - **Review: 0 Critical, 6 Important, 10 Minor.** An independent read-only reviewer plus a
    live attack pass found these. All 6 Important were fixed and re-verified:
    - a `%` link threw away the homepage already read;
    - grounding matched substrings ("React" in "actively");
    - the browser close had no time limit;
    - the PostHog flush could cross `maxDuration`, so it now runs in `after()`;
    - simultaneous requests bypassed the allowance; `reserveAiCall` now inserts first and
      lets only the first 15 proceed (live: 3 at once gave 1 run);
    - browser Back showed a researched job as unresearched; the card now calls
      `router.refresh()`.
  - **Open (Minor, per triage, listed in the change's `design.md`):**
    - names containing "&" (AT&T) fail ownership;
    - domain sellers read as parked;
    - hosted careers pages pass as the company site;
    - off-site redirects and `com.sg`-style domains;
    - `inspect`/`anchors` not deadline-gated;
    - two spec-copy mismatches;
    - failure reasons not logged;
    - `response.ok` unchecked in the card;
    - the save doesn't confirm a row changed;
    - an untyped `JSON.parse` in the bridge.
  - **Measured limitations, kept:**
    - "Picnic Delivery" matched a UK caterer;
    - Jobot isn't flagged as a staffing firm (6 of 7 recruiters flagged, 0 false
      positives);
    - "your edge" prose sometimes claims the candidate's stack matches the company's;
    - 429 bursts longer than 17.5 s still lose pages. Flash answered while flash-lite was
      limited, so a model fallback is the likely fix.
  - **Open questions:**
    - **Does InsForge rotate refresh tokens?** If so, the proxy change could sign a user
      out during a long run. Three simultaneous refreshes with one token all returned 200.
    - Extensions are left behind when a function is killed.
    - The search is not aborted on timeout.
    - **The InsForge chat endpoint is deprecated upstream (project-wide).** InsForge now
      recommends calling OpenRouter directly. Every AI route uses it; research's
      `generate` bridge is the single place to change.

- **Feature 12 Job Details Page (2026-10-22).** `/find-jobs/[id]` shows one saved job.
  It is a server component with five server-only components in
  `components/job-details/`, and the list's rows now link to it. There is no
  migration, no dependency and no PostHog event. OpenSpec change
  `add-job-details-page`.

  - **Sources reconciled in `/architect`:**
    - The design and the build plan beat `project-overview.md`'s structured sections.
      Responsibilities and the other structured columns are always null for Adzuna,
      and they belong to the out-of-scope URL import.
    - Gap skills are purple, per the design and `ui-tokens.md`, not the plan's red.
    - The research card is an empty state with no button. Feature 13 adds the button.
    - Back to Jobs restores the list's `q` / `match` / `sort` / `page`, carried in the
      details URL.
    - The score, reason and skill lists render as one captioned snapshot and are never
      re-filtered against today's profile.
  - **Not found is one indistinguishable 404** for a malformed id, an unknown id and
    another user's job. The id is validated with `z.uuid()` before the query. A
    malformed uuid would otherwise come back from PostgREST as an *error*, and the page
    would tell a user with a typo to "try again".
  - **The `find-jobs` spec requirement was replaced, not modified.** OpenSpec cannot
    drop a single scenario ("Rows do not navigate") from a MODIFIED block, so "Job list
    presentation" was removed with a Reason and Migration. It was re-added as "Job list
    presentation and row navigation", with every other scenario carried over verbatim.
  - **External links pass `safeExternalUrl`** (`http`/`https` only), because React
    renders a `javascript:` href as given. A staged `javascript:alert(1)` never reached
    the HTML.
  - **The score pill's mid band is neutral with an orange dot.** `text-warning` on
    white is about 2.4:1, below AA. `scoreBand()` in `lib/utils.ts` now feeds both the
    bar and the pill.
  - **Verified:**
    - every 404/200 status, plus a tampered query string, which stays on `/find-jobs`;
    - real clicks on the company and date cells, and Tab/Enter, one stop per row,
      with a 900 px focus ring equal to the row width;
    - the Back round trip to page 2 of `q=e` oldest-first;
    - five edge states staged on one row (unscored, empty reason and lists, missing
      facts with a 203-character location, a line break, a `javascript:` URL and an
      empty one), then restored from a backup table with an identical row hash;
    - at 375 px, no horizontal body scroll;
    - lint, `tsc`, build and validate.
  - **Review: 2 Minors, both fixed and re-verified live.**
    - A title with no spaces ran 805 px of text out of a 597 px header box. The
      title and company now `break-words`, and the same probe at 406 px wraps
      cleanly.
    - A null company read four ways: "an unnamed company", "Company not provided",
      "this company", and a blank list cell. One rule now applies (registry
      **Company fallback**): `COMPANY_NOT_PROVIDED` where it stands alone, omitted
      inside sentences. Verified on a staged row, which was then restored with an
      identical hash.
  - **Not exercised live:**
    - **Another user's job.** The dev DB has one user, and InsForge's SQL tool refuses
      `set_config`, so `auth.uid()` could not be impersonated. Ownership rests on the
      query's `id` and `user_id` filters plus the `jobs_select_own` RLS policy
      (`user_id = auth.uid()`, RLS enabled).
    - **The load-failed card.** A read error cannot be forced without changing code.
      A temporary `REVOKE SELECT` on `jobs` was tried and denied by the permission
      system, and the grants were checked unchanged afterwards.

- **Skill lists held to the profile (2026-10-22).** After the model replies,
  `scoreJobs` keeps a matched skill only if it is in `profiles.skills` (in the
  profile's spelling, once), and drops a missing skill the profile lists. The score,
  reason, prompt and tool schema are unchanged. OpenSpec change `filter-match-skills`.

  - **The model invented matched skills on 10 of 45 jobs.** Of 118 matched entries,
    15 were not profile skills: 4 job titles from `job_titles_seeking`, 8 industries
    from `industries`, and Python ×2 and Java ×1 for a candidate with neither. Only 2
    of 130 missing entries contradicted the profile. Feature 10's benchmark found
    "zero invented" on one payload, and the wider sample overturned it. The prompt
    already forbade this, so the check is in code, not wording.
  - **Same skill means equal after normalising** case, spacing and punctuation, with
    `+` and `#` kept. It is not semantic, so "React.js" is not "React". A paraphrase in
    matched is dropped (it under-claims), and one in missing survives.
  - **A list can now be shorter than six, or empty.** The schema's `maxItems: 6` means
    an invented entry has already taken a real skill's slot. Feature 12 needs an empty
    state for "You have".
  - **Dev DB corrected in place, not by migration.** The 11 affected rows were fixed
    by SQL that applies the same rule. Before the real run there was a rolled-back dry
    run, and a check that the SQL and the TypeScript agreed on all 45 rows. Afterwards
    the lists hash equalled the TypeScript's prediction, and the hash of score, reason,
    `found_at`, `run_id` and `external_id` was unchanged.
  - **Verified live:** a "Data Analyst / Boston" search logged
    `removed skills not in the profile { listings: 2, matched: 3 }`, charged exactly one
    `ai_usage` row, and left 0 bad entries across all 55 rows. The 10-case offline
    harness passed. With the filter disabled it failed 9 cases and flagged exactly the
    11 corrected rows, so it does catch a broken filter.
  - **Review: 1 Minor, fixed.** A spec scenario said "every saved listing" where an
    unscored listing is saved with null lists. It now says "every scored listing".

- **Adzuna 503 retry (2026-10-22).** `searchJobs()` retries an Adzuna 503 up to twice,
  with jittered waits, inside the existing 10 s budget, so a momentary refusal no
  longer fails the user's search. The route is unchanged: a 503 that persists still
  fails the run and charges no slot. OpenSpec change `retry-adzuna-unavailable`.

  - **The 503 is burst load-shedding, not a concurrency limit.** This corrects the
    deduplication entry below. Eight concurrent pairs and triples returned 200. Four
    503s and a 429 came only during a burst of about 15 requests in 30 s, and the same
    query a minute later returned 200. So a concurrent pair proves nothing about the
    retry.
  - **Only 503 is retried.** A 429 is the shared per-minute quota, and retrying it
    spends more. Other 5xx, timeouts and network errors were never seen to recover.
  - **Verified without a real 503 on demand:** an 8-case offline harness that stubs
    `fetch`, plus a `NODE_OPTIONS=--import` preload that stubs Adzuna under `next dev`.
    In the first-503 mode, the search succeeded with one retry and charged exactly one
    `ai_usage` row. In the always-503 mode, the form showed the unavailable message
    after 3 requests in 2.2 s: run `failed`, `jobs_found 0`, no `ai_usage` row, no jobs.
  - **Review: 1 Minor, fixed.** The refused body's `cancel()` rejection was swallowed,
    the only empty catch in the app. It is now logged, and harness case i (a rejecting
    `cancel`) proves the retry still goes ahead.

- **Job deduplication (2026-10-22).** A search no longer saves or re-scores a listing
  the user already has. Migration `005` adds `jobs.external_id`,
  `UNIQUE (user_id, external_id)` and a CHECK that every search row carries one. The
  route looks up known ids, scores only the rest, and inserts with conflict-ignore.
  OpenSpec change `add-job-deduplication`.

  - **The key is Adzuna's listing `id`, not title + company**, which reverses the
    Feature 10 note. A probe showed the id is stable across requests and over a month.
    The redirect URL's *path* carries it, and only the query (`se`, `utm_*`) varies.
    Every duplicate pair in the dev DB shared one id, including pairs whose URLs differed.
  - **Both a lookup and the constraint, because each alone fails.** The lookup alone
    races (two tabs). The constraint alone still bills scoring for known jobs, and a
    plain atomic `insert` would reject the whole batch on one conflict.
  - **`upsert(…, { ignoreDuplicates: true })` works on InsForge**, although the SDK
    docs omit it (probed on a throwaway table). The response holds only inserted rows,
    so every count (`newJobs`, strong matches, `jobs_found`, `job_found` events) comes
    from what the DB saved. The unique index must not be partial, or `on_conflict` cannot
    target it.
  - **A re-found job is untouched** (developer decision): same score, Date Found and
    `run_id`. `jobsFound` now means "listings found" and `newJobs` means "saved". The
    all-already-saved outcome is a neutral notice, not the green banner.
  - **Migration collapsed 20 dev rows to 10**, keeping the earliest copy of each, and
    recounted `agent_runs.jobs_found`, so the second September run now reads 0.
  - **Verified live**, counting rows before and after each step:
    - all-known search: no `/chat/completion` in insforge.logs, every row's hash
      unchanged, 0 `job_found` events;
    - mixed search: 5 new, matcher scored exactly 5, 5 events carrying the stored
      scores;
    - staggered race: both requests scored the same 2 listings, one saved them, the
      other reported 0 new, and exactly 2 events fired.
  - **Adversarial review: 0 Critical, 1 Important, 2 Minor. All three were fixed and
    re-verified.**
    - *(Important)* A job saved unscored, because scoring failed, could never be scored
      again: dedup skipped it on every later search, and repeating the search had been
      the only recovery. Now a saved row with a null score joins the scoring call and is
      filled in by an update guarded by `match_score IS NULL`, which never overwrites.
      It is not counted as new and fires no event. Verified live: the gateway 429ed on
      the first attempt, the retry scored the row, and its date and run were unchanged.
    - *(Minor)* The main spec's scoring-failure requirement still said "all discovered
      jobs are saved". It is now modified in the delta.
    - *(Minor)* `005` recounted every run, so any re-run would rewrite history once jobs
      can be deleted. It now subtracts only the duplicates it deletes, in one
      data-modifying CTE, which makes a re-run a proven no-op.
  - **Found, out of scope: Adzuna answers 503 to concurrent requests on one key**,
    even for two different queries. The key is shared by all users, so two people
    searching at the same moment means one sees "Job search is unavailable". That one
    failure is handled cleanly (run failed, no slot charged), but it is a real
    production problem. *(Fixed and re-diagnosed by `retry-adzuna-unavailable` above:
    the 503 is burst load-shedding, not a concurrency limit.)*

- **Fix: searches saved every listing unscored (2026-09-24).** One live search
  logged `scored 0 of 10` with no error line. The obvious suspect — entries with
  string-typed `job_index`/`match_score` silently dropped by the schema's
  `.catch(undefined)` — was **refuted by the backend request log**: the failing
  `/chat/completion` returned **284 bytes** against 5,851 for a good one, and ten
  entries of any shape need 467+. Replaying that exact request against the
  gateway (no route, no rate-limit slot) reproduced it at the first call.

  - **Root cause: flash-lite intermittently answers the forced tool call with an
    empty `record_matches({"matches":[]})`** — sometimes alone (4 completion
    tokens, <1.5s), once followed by a second call that `matcher.ts` never read,
    because it read only `tool_calls[0]`. An empty array is schema-valid, so
    nothing rejected it. 3 of 19 first replies on that payload opened empty.
  - **Three changes, each measured.** (1) Read *every* tool call and concatenate
    their entries — index placement already makes that safe. (2) One retry when a
    reply leaves jobs unscored; earlier scores win, the retry only fills gaps, and
    it is skipped if the first attempt took over 20s so the route cannot overrun
    `maxDuration`. It caught a live empty reply in the benchmark. (3) `minItems`
    pinned to the job count on `matches`. A probe proved the gateway **enforces**
    it (asked for an empty list, the model still returned 3 of 3 required), and
    10 of 10 calls then scored at the first attempt with no filler entries.
  - **No `maxItems`, deliberately:** a probe showed a capped array makes the model
    spill the rest into extra parallel tool calls rather than stop — more evidence
    for (1), and no saving.
  - **The retry does not consume a search slot** — the flakiness is the model's.
    Worst case is therefore 20 billed calls an hour, recorded in `LIMITS`.
  - **Drops are now counted and logged** per reason (`noIndex`,
    `indexOutOfRange`, `duplicateIndex`, `noScore`) with the raw entry count and
    the *shape* of the first dropped entry — key names and value kinds such as
    "numeric string", never values, since the reasons are written about the
    profile. The gateway reports usage in camelCase (`completionTokens`), not
    OpenAI's snake_case.
  - **Surplus entries are common and harmless:** 5 of 28 direct replies appended
    extra entries at out-of-range indices (one repeated the whole list as 10-19,
    ~2,000 tokens against the 3,072 cap). They log at info level.
  - **Fixed later by `filter-match-skills`:** one good reply listed React and
    TypeScript as *missing* skills though both are in the profile. Measuring it showed
    the larger defect was in `matched_skills` (see the entry at the top).

- **Feature 11 Filter + Sort + Pagination (2026-09-24).** `/find-jobs` no longer
  fetches every saved job and slices it in the browser. The page reads `q` /
  `match` / `sort` / `page` from the URL and runs one filtered, ordered, counted,
  ranged query for twenty rows; `JobsTable` renders them and writes the URL. No
  migration, no dependency, no new PostHog event. OpenSpec change
  `add-server-side-job-list`.

  - **The URL is the list's state, and `lib/job-list-params.ts` owns the
    contract** — parse on the server, write hrefs on the client. Two callers is
    what clears `architecture.md`'s single-caller rule. A filtered view is now
    linkable and survives a reload; `SearchControls`' `router.refresh()` keeps it.
  - **Every sort ends with `id`.** All rows of one search share an identical
    `found_at`, so ties are the normal case, and offset paging over a partial
    order can repeat or skip a row with nothing looking wrong. Verified: 46 of 46
    unique across three pages for each sort, order hash-equal to a SQL oracle.
  - **Only one `.or()` per query.** Two `or=` parameters fail with PGRST100
    through the InsForge records endpoint (PostgREST alone would AND them); the
    text and band groups nest under one `and(...)`.
  - **A page past the end is refused, not returned empty.** PostgREST answers it
    with 416 / PGRST103 and `postgrest-js` then reports no count, so the page asks
    page 1 for the total and fetches the last page. An offset exactly on the total
    is *not* refused (200, empty, counted), so the ordinary clamp stays too. The
    design had assumed a count would come back; `?page=99` rendered "Could not
    load your jobs" until this was measured.
  - **Unscored jobs stay in the Low band** so the bands partition the list — the
    shipped behaviour kept, the spec wording amended. `*` in the filter is a
    wildcard (PostgREST rewrites it); every other character is literal, proven for
    each metacharacter on its own.
  - **"No jobs yet" vs "no matches" is decided by the server**: free in every
    case but one, where a single `limit(1)` probe runs. A failed session read is
    now a load failure, not an empty account.
  - **The client keeps a draft and an `intended` view in state, not refs** —
    `eslint-config-next`'s `react-hooks/refs` forbids reading refs during render,
    which the resync needs. Filter text is compared via the parser's own
    `normalizeQuery`; comparing raw text deleted a trailing space mid-phrase.
  - **The current page had never been highlighted.** `bg-accent-muted` was
    appended over `bg-surface`, and stylesheet order, not class order, decides.
    Fixed with a separate class; recorded as the Variant Class Standard in
    `ui-registry.md`. Pagination is now windowed per the design asset.
  - **Deduplication moved to its own change** — it is a write-path problem; a
    pre-dedup count beside a post-dedup range would make the footer lie.
  - **Adversarial review: 0 Critical, 2 Important, 9 Minor**, run as an
    independent read-only pass plus a live attack. Both Important fixed:
    `aria-busy` announces nothing, so a `role="status"` region now speaks
    "Updating results…" (outside the busy section, or it would be held back
    too); and a navbar link clicked within 300 ms of typing was swallowed by the
    debounce's late `replace` (reproduced 3/3) — waiting text is now sent on
    blur, and Back/Forward cancels it. Seven Minors fixed too: page numbers past
    10,000 clamp instead of resetting, the filter cut counts code points and
    trims again so `normalizeQuery` is idempotent (fuzzed, 100k strings), the
    current page's button is a no-op, the date cell no longer stacks two text
    colours, three comments corrected, one spec scenario qualified. Accepted:
    clicking Next within 300 ms of typing lands on page 2 of the new filter —
    the user asked for the next page.
  - **Found in verification, out of scope:** the one real search scored 0 of 10
    listings (`[agent/matcher] scored 0 of 10`, no error logged). Spun out as its
    own task — the cause was an empty tool call, not dropped entries; see the fix
    entry above.

- **Feature 10 Adzuna Job Discovery (2026-09-02).** `/find-jobs` now reads real
  data. `POST /api/agent/find` queries Adzuna, scores the results against the
  profile in **one batched gateway call**, and writes `agent_runs` + `jobs`. The
  24-row mock array is gone; the page is an async server component. No migration
  — `agent_runs`, `jobs` and `ai_usage.route` already carried everything needed.
  OpenSpec change `add-adzuna-job-discovery`.

  - **Adzuna credentials get their own lazily-validated accessor**
    (`serverEnv()` in `lib/env.ts`), NOT an entry in `envSchema`. `lib/env.ts` is
    imported by `lib/insforge-client.ts` (browser) and `proxy.ts` (Edge), and
    `loadEnv()` runs at module load — Next inlines only `NEXT_PUBLIC_*` into the
    client bundle, so a server-only key in that schema throws while the bundle is
    still evaluating. `insforge-client.ts` has no importers today, so it would
    have shipped green and detonated later, far from the cause. Do not "tidy" the
    two schemas into one.
  - **`job_index` on every scored entry, never positional trust.** Same call
    Feature 08 made with `role_index`: a model returning 7 of 10 would otherwise
    shift every later score onto the wrong employer, and all ten rows would still
    render plausibly. Verified against a response with a duplicate index, an
    out-of-range index, and a missing entry.
  - **Match scores are clamped and rounded before the insert.** Not hygiene:
    `match_score` has `CHECK (0..100)` and all ten rows go in one atomic
    `insert([...])`, so a single model-produced `105` would reject the whole
    batch and turn a good search into a service error.
  - **Rate-limit check before Adzuna, `recordAiCall` after it.** The check also
    caps the Adzuna free-tier quota, which is shared across all users rather than
    per-account. The split means a zero-result search still consumes a slot (so a
    loop of nonsense queries cannot drain the quota) while a provider *outage*
    never charges the user.
  - **The model benchmark reversed the starting assumption.** Feature 08 chose
    `gemini-2.5-flash` because flash-lite made a specific visible error there; on
    this task it makes none. Measured on the same payload: both 10/10 with correct
    indices, both inventing zero skills, flash-lite slightly better spread and
    ~3.6x cheaper (~$0.0007 vs ~$0.0025 a search). **`gemini-2.5-flash-lite`
    ships.** A model chosen for one task is not automatically right for the next —
    measure per task, which is what the standard already says.
  - **`job_search_started` fired twice per search until verification caught it.**
    Both halves emitted it — 7 events for 4 searches, and a rate-limited search
    that never ran was still counted. The route owns it now: only the server knows
    whether a search survived the rate-limit check. `SearchControls` lost its
    `userId` prop as a result. The planning artifacts had assigned the event to
    both halves; that was the actual defect.
  - **Three defects the adversarial review caught, all fixed before archive.**
    (1) The code contradicted its own design on rate limiting: `recordAiCall` sat
    after the zero-result branch, so a search that found nothing consumed no
    allowance unit — meaning a loop of zero-result queries could drain the shared
    Adzuna quota while the limiter read zero, defeating the whole reason the check
    runs before the provider. Proven by measurement (`ai_usage` unchanged at 6
    across a zero-result search), fixed, re-measured (6 -> 7). (2) The "Jobs by
    Adzuna" credit required by `project-overview.md` and the provider's terms was
    missing from both the implementation *and* the proposal — a planning gap, not
    just a coding one. (3) An unrecognised country silently falls back to a US
    search, so "Berlin, Germany" returned nothing while the empty-state copy said
    "try a broader location" — advice that could never work. The copy now names the
    four searchable markets.
  - **Adzuna's `redirect_url` is a per-request tracking link, so it cannot be a
    dedup key.** Three searches for one query produced 8 listings at 3 copies each,
    with three *different* `external_apply_url` values — grouping by URL finds zero
    duplicates. Feature 11 owns dedup and needs a composite key (title + company at
    minimum). Recorded here because the obvious key looks correct and is not.
  - **Scoring failure degrades to saved-but-unscored jobs**, mirroring Feature
    08's "a failed rewrite degrades to plain-but-correct". The listings are real
    and the user paid the wait; a repeat search bills them again.
  - **Counts come from the response, not from props** — reversing Feature 09's
    decision, deliberately. That decision existed so the banner could not
    contradict the rows; once the table holds history the truthful number is the
    *run's*, and `jobs.length` would report "Found 27 jobs" after a search that
    found 3. `ui-registry.md` was rewritten rather than left contradicting it.
  - **Country inference matches country names only.** "San Francisco, CA" is
    California, "Indianapolis, IN" is Indiana, "London, ON" is Ontario. A city or
    state list looks helpful and silently searches the wrong country, whose only
    symptom is an empty result the user cannot explain.
  - **Four documented conflicts resolved**: `agent/adzuna.ts` over
    `lib/adzuna.ts` (`architecture.md` contradicted itself; the stale `lib/` line
    is deleted); `serverEnv()` over `process.env.X!`; HTTP 200 + `{success:false}`
    over the doc's `status: 500` (both shipped routes already did this, and
    clients read `result.success`); and no `agent_logs` writer.
  - **Two deliberate deferrals, recorded as decisions rather than omissions.**
    `agent_logs` has no writer — `code-standards.md` asserts a `logAgentError()`
    that does not exist, and building the whole path for one caller was out of
    scope; Feature 13 needs it and should build it. `agent/types.ts` was not
    created — each agent type has one owning module and at most two consumers, so
    it would be a barrel by another name. Both are noted in `architecture.md`.
  - **`found_at` is left to the database default**, not stamped by the caller —
    the list renders it as "2 hours ago", and a caller-set value invites a
    client/server clock disagreement in exactly that column.
  - **`library-docs.md`'s Adzuna snippet has a real bug**: it reads
    `salary_max!` while guarding only on `salary_min`, so a listing with one
    figure throws. `formatSalary()` handles min-only, max-only and equal values.

- **Feature 09 Find Jobs Page — Full UI (2026-09-02).** `/find-jobs` now exists;
  the Navbar link had 404'd since Feature 01. Search controls, filter bar, a
  six-column table, and pagination over a 24-job mock array held in
  `app/(app)/find-jobs/page.tsx`. No Adzuna, no DB, no AI, no PostHog event, no
  new dependency, no migration. OpenSpec change `add-find-jobs-ui`.

  **Four source conflicts, all resolved before implementation.**

  1. **SOURCE column: build-plan wins over the design — a deliberate inversion.**
     `context/designs/find-jobs.png` draws five columns; `build-plan.md` Feature
     09 and `project-overview.md` both list a Search/URL badge. The project's
     default is that the design asset wins (that is why Feature 05 dropped the
     cover-letter-tone dropdown). The developer overrode the default here:
     `jobs.source` is a real migrated column with a documented badge token pair,
     Feature 10 writes `'search'` and a later URL-paste flow writes `'url'`, and
     the design simply predates the distinction. **Recorded because it inverts
     the usual precedence** — do not read it as drift.
  2. **Rows are hover-only, not links.** `project-overview.md` says a row click
     opens the job details page, but `/find-jobs/[id]` is Feature 12. Linking now
     would ship a known 404 — the project already carried one of those (the
     dashboard → `/profile` link, tech debt #10). Feature 12 adds the link when
     the destination exists.
  3. **Filter / sort / search / pagination are live client-side** over the mock
     array, per Feature 05's local-interactivity precedent, so Feature 11 is a
     data-source swap rather than building the behaviour from scratch. The rules
     are plain functions over an array for exactly that reason.
  4. **Score bars follow the tokens, not the design.** The PNG paints the 88%
     and 85% bars blue; the 2026-07-31 reconciliation (below) already settled
     this in favour of `ui-tokens.md`. Green from 70, orange 50–69, gray below
     50. **No blue appears in a score bar.**

  **The 70 boundary is one exported constant.** `HIGH_MATCH_THRESHOLD` in
  `lib/utils.ts` is read by both the High Match filter and the green score band —
  they are the same boundary, so a green bar is exactly a row that filter keeps.
  This is the Feature 08 rule applied preventively: last session's Critical bug
  was two derivations of one list disagreeing, and two `70` literals would have
  been free to drift the same way.

  **Three copy and count decisions where the design is internally inconsistent.**
  Its footer reads "Showing 1 to 6 of 24" beside page buttons numbered to 8, but
  24 items at 6 per page is 4 pages — so the page count is **derived** from the
  filtered total and renders 4. There is consequently no ellipsis: one button per
  page, because truncation logic could not be exercised at this scale and
  unverifiable code is worse than none. And the banner's "Found 8 jobs and saved
  4 strong matches" was copy written against an 8-row mock; the counts are now
  derived and passed in as props, so the summary cannot contradict the rows on
  screen. Feature 11 raises the page size to 20; Feature 10 reports the real
  run's counts.

  **`JobsTable` is the stateful container.** Filter, sort and pagination all read
  one derived list, so one component must own it, and `architecture.md` fixes
  this directory at four files — a fifth `JobsList.tsx` wrapper would contradict
  it. Recorded in `ui-registry.md` and `architecture.md` because the name
  undersells the role.

  **Placement details worth keeping.** `HIGH_MATCH_THRESHOLD` went into
  `lib/utils.ts`, not `types/index.ts`: that file is types-only and fully
  erasable, and a runtime value there would make every importer pull a runtime
  module. `page.tsx` is a plain (non-async) server component — it awaits nothing
  until Feature 10 reads `jobs`. Mock data lives in `page.tsx`, the first file
  Feature 10 opens, rather than a `lib/` module that would outlive its purpose by
  looking like infrastructure.

  Three new `ui-registry.md` patterns: **success banner** (the third variant
  beside neutral and error), **data table (jobs list)**, and **inline match score
  bar**, plus two documented Card padding overrides (`p-4` filter toolbar, and no
  card padding on the table card).

  **Adversarial `/feature-review` — 3 Minor findings, 2 fixed.** No Critical, no
  Important. Fixed: the row's `<th scope="row">` was computing `text-align:
  center` from the UA stylesheet, invisible only because a `display:flex` child
  filled the content box (`text-left` is now explicit); and the score bar was
  announced twice per row, once via `role="img"` and again by the adjacent
  visible percentage (the bar is now `aria-hidden`, so the text carries the
  value). **Deferred to Feature 10:** the empty state's copy assumes filters
  emptied the list, so a first-ever visit with zero jobs and no filters would
  read "no jobs match the current filters" with no Clear button — unreachable
  while the array is hardcoded. A comment marks the spot in `JobsTable.tsx`.

  Worth knowing when verifying UI in the Browser pane: **with an emulated
  viewport in a small pane, clicks land at the wrong coordinates** — one reported
  at x=1307 was delivered at x=5392, which reads exactly like a dead button.
  Reset viewport emulation before concluding a control is broken; a
  capture-phase click listener tells you which it is.

- **Phase 2 adversarial review — 11 findings, 10 fixed (2026-09-01).** A
  `/feature-review` pass over Features 05–08 as an adversarial reviewer (now the
  skill's default). Two findings were proven by compiling
  `resume-document.tsx` outside Next.js and rendering synthetic profiles, rather
  than argued from the source.

  **The generated resume printed one job's achievements under another employer.**
  `buildModelInput` indexed `profile.work_experience` unfiltered while the
  document rendered a *filtered* list and looked bullets up by the filtered
  index. Any dropped role — one with neither company nor job title, which
  `stripBlankRoles` still persists — shifted every later role's bullets by one.
  Demonstrated: with a ghost role first, bullets addressed to the real employer
  were discarded (output byte-identical to the no-prose baseline apart from the
  PDF `/ID`) and the ghost role's bullets were printed in its place. Fixed with
  one exported `renderableRoles(profile)` that both the route and the document
  derive from, so the mismatch is now unrepresentable. **Feature 13 note:** when
  a model's output is keyed by position into a list, exactly one function may
  compute that list.

  **The "single-page" PDF was two pages, and raising `MAX_BULLETS_PER_ROLE` from
  4 to 6 caused it.** Measured: 3 roles × 6 one-line bullets + 43 skills → 2
  pages; the same profile with 2 roles → 1 page. The fixture profile has 43
  skills and *two* roles, which is exactly why manual verification missed it.
  Fixed by construction rather than by picking a new constant:
  `renderResumePdf` now renders, counts pages from the PDF page tree, and steps
  down `PAGE_FIT_LADDER` until it fits. The ladder **tightens type before it
  drops a bullet** — a denser resume still says everything the candidate did.
  Its first rung is the previous behaviour, so anything that already fitted
  renders byte-identically. Verified 1 page at 3 roles × 6 wrapping bullets +
  100 skills, and verified that a profile which fits is not trimmed.

  **Extraction was destroying values the user had typed.** `handleExtracted`
  bumps `formKey` to remount the form; the 17 named inputs are uncontrolled, so
  their DOM values were discarded and re-seeded from stored data. Typing a phone
  number and then extracting a resume that states no phone silently erased it.
  `draftFromForm` now reads the live form back before merging. Separately,
  `ExtractedProfile.education` is a new `ExtractedEducation` whose unstated
  sub-fields are **absent** rather than `null`/`""`, merged per sub-field — a
  resume naming only an institution used to clear a stored degree, field and
  year, quietly turning a complete profile incomplete.

  **The in-flight ref guard was applied to one button out of four.** Extract,
  Save and drag-and-drop upload all still relied on `disabled`, which lands a
  render too late — the exact defect fixed for Generate. Extraction is the
  costlier one (probe + extraction = two gateway calls), and a double first-ever
  Save raced two inserts of the same primary key, reporting failure on a save
  that succeeded. All four now hold a `useRef`. **Rule for Features 10 and 13:
  every billed action needs a ref, not a `disabled` attribute.**

  Also: server-side PDF magic-byte check (`File.type` is a caller's claim, not a
  fact about the bytes); `saveProfile` no longer writes a null email over a
  stored one; the generate route calls `revalidatePath("/profile")` so the
  freshly written `generated_resume_key` is visible to the page; and the
  `OPENAI_API_KEY` snippets left live in `architecture.md` and
  `library-docs.md` — which contradict `code-standards.md` and were the next
  thing Feature 13 would have copied — are now placeholders under an explicit
  UNRESOLVED note.

  **Server-side rate limiting for AI routes (the eleventh finding).** The
  client's ref guards stop an accidental double click but not a `for` loop
  against the endpoint, and every gateway call is billed against a $1/month
  credit. New table `ai_usage` (migration `004`, **applied**) holds one row per
  billed call; `lib/ai-rate-limit.ts` holds the limits and both helpers. Not in
  process memory, deliberately — serverless instances share none, so an
  in-memory counter is per-instance and therefore not a limit.

  Design points worth keeping. **A log, not a counter per window:** append-only,
  so the check never read-modify-writes shared state, and it doubles as the cost
  telemetry Features 10 and 13 will want. **One round trip:** PostgREST returns
  an exact count alongside the rows, so `limit(1)` on an ascending order yields
  both "how many in the window" and "the oldest one in it" — and the oldest is
  what determines when a slot frees up. **RLS is select-own and insert-own with
  no update or delete policy** — a limit a user can clear is not a limit, and a
  user inserting spurious rows only lowers their own quota. **`route` has no
  CHECK constraint**, unlike the other enum-ish columns here, because otherwise
  every new AI route becomes a migration; the closed set is `AI_ROUTE` in
  TypeScript. **The check sits after the free failure cases** so a user with no
  resume still gets "upload a resume", not "too many requests". **Recorded
  before the call, not after**, because the cost lands whether or not the result
  is usable. **Fails open** if its own count query errors: a cost guard that
  takes the feature down when its bookkeeping hiccups is worse than one that
  occasionally lets a call through.

  Verified live against the real backend, one billed generation total: ten
  synthetic rows in the window → Generate refused in under 4s with "try again in
  about 47 minutes" and **no gateway call**; the pre-cleanup count was still
  exactly ten, proving a refused request does not count against the limit; after
  clearing, one real generation produced a **1-page** PDF, offered the signed
  download, and recorded exactly one row scoped to that user.

  `openspec/specs/profile/spec.md` gained an **AI request rate limiting**
  requirement. Note that it was edited directly rather than through a change
  under `openspec/changes/` — there was no active change to attach it to. Worth
  reconstructing as a retroactive change if the paper trail matters.

  **Retention is unhandled:** rows outlive their window and nothing prunes them
  (~240/user/day at the current limits). The cleanup statement is in the
  migration, waiting for a scheduled job.

- **Feature 08 Resume PDF Generation from Profile (2026-09-01).** `POST /api/resume/generate` reads the saved profile, has the InsForge AI gateway rewrite it into prose, renders a one-page PDF with `@react-pdf/renderer`, uploads it, and returns a 300s signed URL. Migration `003` adds `generated_resume_url` / `generated_resume_key`. Phase 2 is complete.

  **Two storage slots, not one — this is the load-bearing decision.** `build-plan.md` Feature 08 says to upsert the generated PDF over `resumes/{user_id}/resume.pdf`. That object is the CV the user uploaded in Feature 06, and its key is exactly what Feature 07's extraction reads, so following the plan would have deleted the user's source document and made "Extract from Resume" re-extract the model's own output, degrading further every round. Built instead: `generated-resume.pdf` alongside `resume.pdf`, each with its own url/key pair. Verified after 8 generations — `resume_pdf_key` and its url hash byte-identical, `resume.pdf` still carrying its original upload timestamp, and extraction still returning the *uploaded* CV's title ("Frontend / Full-Stack Engineer", which differs from the generated PDF's "Front-end Engineer" — proof it read the right file).

  **The model never sees the facts.** Rather than a prompt rule against inventing, the `record_resume` tool schema carries *prose only* — a summary and per-role bullets. Names, employers, titles, dates, degrees, and skills go from the profile row straight into the PDF, so there is no field the model can corrupt. Verified: every employer, year, and institution in the output appears in the stored profile. When the rewrite fails entirely (tested with a bogus model id) the PDF still renders from stored text and simply omits the summary — never a hole, never an invention.

  **Never trust a PDF that "looks fine" — decode it.** Five defects survived lint, build, and TypeScript, and were caught only by rendering the document and reading its text operators. (1) The built-in **Helvetica is WinAnsi-only**: it mangled Cyrillic into garbage bytes and silently dropped every `•` and `—`, so bullets were invisible for *all* users. Inter Regular/SemiBold are now bundled at `app/api/resume/generate/fonts/` and registered. (2) The name overlapped the title — baselines 6pt apart for a 22pt line; the page's `lineHeight` did not give it a tall enough box. (3) `letterSpacing` on section headings made each glyph its own positioned run, so extraction returned `S U M M A RY`; an ATS looks for `EXPERIENCE` and would have found noise. Removed. (4) A 43-skill list rendered with per-item separators spilled onto page 2. (5) A double click fired **two billed AI calls** — `setGenerating(true)` is async, so both clicks read `generating === false`; the `disabled` attribute alone is not a guard, a `useRef` is.

  **Model measured, not assumed.** `google/gemini-2.5-flash` at 779 in / 264 out ≈ **$0.00089** per generation (~1,100 on the free $1/month). `gemini-2.5-flash-lite` is ~5x cheaper and produced comparable bullets, but wrote the *current* job in the past tense — reads as though the candidate has left. Not worth the saving at this volume.

  **Two Next.js/SDK facts worth keeping.** `@react-pdf/renderer` needs **no** `serverExternalPackages` entry (already a Next.js default), but fonts read from disk **do** need `outputFileTracingIncludes` — nothing imports them, so the serverless bundle ships without them and fails only in production, the same trap `maxDuration` set in Feature 07. And `storage.upload()` takes `File | Blob`, not the `Buffer` that `renderToBuffer` returns; the `Uint8Array` copy is required because a Buffer may be backed by a SharedArrayBuffer and is not assignable to `BlobPart`.

  **UI.** The inert "Generate Resume from Profile" CTA is live, gated on the computed `getProfileCompletion(...).isComplete` (the same helper the attention banner uses, so gate and banner cannot disagree) rather than the persisted `is_complete` flag. Download is a short-lived signed link — the bucket is private and the stored url returns 401. No new component files; no new PostHog event. The **Inert primary CTA** pattern in `ui-registry.md` is retired: this was its only user, and a real `disabled` button is announced to assistive tech where a permanently-styled fake one is not.

- **Feature 07 AI Profile Extraction from Resume (2026-08-28).** Extraction runs through the **InsForge AI gateway** (`insforge.ai.chat.completions.create`), not OpenAI directly — no `OPENAI_API_KEY`, no `openai` package, no `pdf-parse`. The PDF is sent natively as a `file` part with `fileParser`, via a 5-minute signed storage URL that is never returned to the browser. `architecture.md`, `code-standards.md`, and `library-docs.md` were reconciled to match; the legacy OpenAI and pdf-parse sections are marked SUPERSEDED. Two model constants, both benchmarked rather than guessed: `EXTRACTION_MODEL` = `google/gemini-2.5-flash` (only candidate scoring 8/8 on ground-truth checks) and `PROBE_MODEL` = `google/gemini-2.5-flash-lite` at `maxTokens: 24`. Roughly **$0.0017 per extraction**, about 580 on the free plan's $1/month credit. **Do not downgrade the extraction model for cost** — `flash-lite` misspelled the surname and got the city wrong, `gpt-4o-mini` dropped LinkedIn/degree/institution, `gpt-5-nano` never calls the tool. Table in `context/library-docs.md`.

  **Extract vs. Skip reconciled.** `project-overview.md` describes two options on upload (Extract / Skip), `build-plan.md` describes one Extract button, and `designs/profile.png` shows only the empty state and is silent. Built a single Extract action: Feature 06 already stores the resume on file-select, so a Skip button would perform no action.

  **Two traps worth remembering.** (1) The SDK's HTTP client defaults to a **30s timeout**, which a real multi-page CV exceeds; the AI call constructs its own client at 120s while session reads keep the default. (2) **Never force a tool call on input the model may not be able to read.** With `toolChoice: "required"` a text-free PDF made the model fabricate a complete profile ("John Doe", San Francisco, generic skills) and return it as a success, filling the form with data a user could save. Prompt rules forbidding invention, a required `document_contains_resume` flag, and relaxing to `toolChoice: "auto"` all failed to stop it. Fixed with a **readability probe** — a separate call with no tool attached that copies the document's first words or replies `EMPTY_DOCUMENT`, correct 10/10 across blank and real CVs. This restores the guard `build-plan.md` originally specified for `pdf-parse`; only the mechanism changed.

  **`maxDuration` is mandatory on AI routes.** Extraction takes 20–40s; without `export const maxDuration = 120` the route inherits the serverless default (10s Vercel Hobby, 15s Pro) and dies in production while passing every local test, because dev has no limit. Every later AI route (Features 08, 10, 13) needs the same export. Also cap output with `maxTokens` — output is the dominant cost.

  **Shared route types live in `types/index.ts`.** `ExtractedProfile` / `ExtractActionResult` started out declared in the route and imported by components, which pointed `components/` → `app/api/` against `architecture.md`. Moved before the pattern could be copied by the next three AI features.

  **Form wiring — no new component files.** `ProfileForm` now renders `ResumeUpload` (outside its `<form>`) and owns a `draft` state; a `formKey` remount makes the ~20 uncontrolled `defaultValue` inputs re-read it, avoiding a risky controlled-input rewrite of Feature 06's verified save path. Extraction merges over the draft so fields the resume omits are not blanked, and persists nothing until Save Profile. No new PostHog event.

- **Feature 06 Profile Save Logic (2026-08-18).** Persist only `is_complete`; completion % and missing tags are computed at read time (`lib/profile-completion.ts`). Added `profiles.resume_pdf_key` (SQL in `db/migrations/002_add_resume_pdf_key.sql`), applied via InsForge MCP `run-raw-sql` and confirmed with `get-table-schema`. Private `resumes` bucket present. `uploadResume` on file select; `saveProfile` writes form fields only. `profile_completed` fires client-side once on false→true. No `upsert: true`; persist returned storage url+key; reject keys whose first segment is not `user.id`. Cover letter tone still unwritten. `SelectField`/`TagInput` remain private in `ProfileForm.tsx`. Server Action body limit raised to 6mb in `next.config.ts` so 5MB PDFs can reach the action. No new component files; `/imprint` recorded inline form errors and the inert Generate Resume CTA. `/impeccable document` skipped — no visual-system change.

- **Feature 05 Profile Page — "Cover Letter Tone" dropdown omitted (2026-07-31).** `build-plan.md` Feature 05 lists it under Job Preferences, but the binding design (`context/designs/profile.png`) omits it and cover-letter generation is explicitly out of product scope. User confirmed: design wins. The `profiles.cover_letter_tone` DB column stays; the UI never exposes it unless a cover-letter feature is scoped.
- **Feature 05 Profile Page — scope decisions.** Mock UI with local client-side interactivity only (skill/industry tags add-remove, up to 3 work-experience roles via "+ Add role", Currently-working checkbox disables End Date, resume dropzone shows the selected filename). No save/upload logic, no `profile_completed` event (both Feature 06). Email is the one real value — pre-filled read-only from the InsForge session in the server page. Attention banner (70% ring, PHONE/LOCATION/EDUCATION tags) is hardcoded mock; real completion math arrives with Feature 06. Banner markup lives in `app/(app)/profile/page.tsx` composing `CompletionIndicator` — architecture.md's component tree lists exactly `ProfileForm` / `ResumeUpload` / `ResumePreview` / `CompletionIndicator`, so no extra banner component was invented; `ResumePreview.tsx` is deferred until a feature displays an uploaded resume.

- **Match-score bar color thresholds reconciled (2026-07-31).** `ui-tokens.md` and `ui-rules.md` disagreed on fill ranges (90/70/50 vs 80/60 breakpoints). Resolved in favor of `ui-tokens.md` because its green-from-70 boundary matches the product's High Match filter (`match_score >= 70`, build-plan.md Feature 11). Canonical: green (#10B981) at 70–100, orange (#FF8904) at 50–69, gray (#99A1AF) below 50; blue never appears in score bars. `ui-rules.md` and root `DESIGN.md` updated to agree. Applies when Features 09–12 build the score bar.
- **Feature 04 Database Schema — "tailored fields" on `jobs` skipped.** `build-plan.md` Feature 04 mentions "tailored fields", but the `jobs` schema in `architecture.md` (the schema source of truth) has no such columns and no feature in the 17-feature plan ever writes tailored-resume or cover-letter data (the dashboard's tailoring chart and cover-letter stat are mock-only in Feature 14; Feature 15 replaces the cover-letter stat with "Jobs This Week"). Built exactly the `architecture.md` schema. If a tailoring feature is added later, add the columns then.
- **Feature 04 Database Schema — `user_id` FKs reference `auth.users(id)`, not `profiles(id)`.** A `profiles` row only exists after the user first saves their profile (Feature 06), so referencing `profiles` would block agent runs for users without a saved profile (or force a profile-creation trigger, out of scope for a schema-only feature). Since `profiles.id` = `auth.users.id`, the values are identical. `profiles.id` itself references `auth.users(id) ON DELETE CASCADE`.
- **Feature 04 Database Schema — implementation details.** Migration SQL committed at `db/migrations/001_initial_schema.sql` (source of truth), applied via InsForge MCP `run-raw-sql`. CHECK constraints on agent-written enum-ish columns (`agent_runs.status`, `jobs.source`, `jobs.match_score` 0–100, `agent_logs.level`); profiles dropdown fields stay free text (UI-constrained). RLS enabled on all four tables with per-operation policies on `auth.uid()` (no `TO` role clause — the `auth.uid()` check is the gate; anon matches nothing). `jobs.run_id` and `agent_logs.job_id` are nullable with `ON DELETE SET NULL`. Private `resumes` bucket created; per-user path scoping is mediated server-side (InsForge storage has no path-scoped policy surface). Verified: `get-table-schema` on all four tables, bucket in metadata, and a live negative RLS test (anon-key REST read returns `[]`, anon-key insert rejected with 42501). `ui-registry.md` untouched — no UI in this feature.

- **Feature 03 PostHog Initialization — scoped to init + identify + reset only.** A `/review` pass found the branch had drifted ahead of the plan: it added marketing-funnel events (`landing_cta_clicked` via a `components/CTALink.tsx` + `.posthog-events.json`) and bespoke auth capture events (`oauth_sign_in_started`, `sign_in_completed`, `sign_in_failed`, `sign_out`), none of which are in the approved event list in `code-standards.md`. Per "don't build ahead of the stage," all of these were removed. Feature 03 now contains exactly: client init (`instrumentation-client.ts`), client-side `identify` (`components/PostHogIdentify.tsx`, rendered in `app/(app)/layout.tsx`), and client-side `reset` on logout (new `components/layout/LogoutButton.tsx`). The four product events (`job_search_started`, `job_found`, `profile_completed`, `company_researched`) remain deferred to their owning features.
- **Context docs reconciled to the real init approach.** The PostHog sections of `library-docs.md` / `code-standards.md` / `architecture.md` were written for an older pattern (`lib/posthog-client.ts` + `initPostHog()` + `NEXT_PUBLIC_POSTHOG_KEY` + manual pageviews). Updated to match the actual, correct Next.js 15.3+ setup: init in root `instrumentation-client.ts`, env var `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, `/ingest` reverse proxy in `next.config.ts`, and autocapture + automatic pageviews left ON. `lib/posthog-server.ts` is kept as initialized scaffolding for the future server-side events but is currently unused.
- **Homepage components consolidated to match architecture.md** — Testimonial.tsx and BottomCTA.tsx were originally built as separate components, but a review flagged that architecture.md only plans for `Hero.tsx`, `HowItWorks.tsx`, `Features.tsx` under `components/homepage/`. Merged the testimonial quote section and bottom gradient CTA banner into a single `HowItWorks.tsx` component (neither section is reused elsewhere on the site). `app/page.tsx` and `ui-registry.md` updated accordingly.
- **Button radius/padding standardized** — CTAButtons.tsx and Navbar.tsx's "Start for Free" button originally used `rounded-lg` / `px-6 py-2.5`, which drifted from the documented button token spec (`rounded-md`, `px-4 py-2` per ui-tokens.md and ui-rules.md). Fixed to match tokens exactly.
- **Removed Playfair Display font** — Testimonial quote (now inside HowItWorks.tsx) previously used `next/font/google` Playfair Display for stylistic emphasis. This violated the "Inter only" font invariant in ui-tokens.md. Replaced with Inter (project default) using `font-semibold italic` for visual distinction instead of a secondary typeface.
- **CTA auth-aware routing deferred** — build-plan.md specifies "Get Started"/"Start for Free" should route to `/dashboard` if authenticated, `/login` if not. This logic is intentionally deferred until Feature 02 Auth is built, since no auth state exists yet. All CTAs currently route to `/login` unconditionally. Must be revisited once auth is implemented.
- **Feature 02 Auth — post-review cleanup** — a 3-layer `/review` surfaced 16 issues on the initial auth build. Fixes applied before Feature 03:
  - **File layout aligned to architecture.md**: renamed `lib/insforge/client.ts` → `lib/insforge-client.ts` and `lib/insforge/server.ts` → `lib/insforge-server.ts`; moved `app/login/` → `app/(auth)/login/` and callback → `app/(auth)/callback/page.tsx`; removed dead `app/api/auth/callback|github|google/` folders.
  - **Server-action auth**: replaced form-action + separate route handlers with `actions/auth.ts` (`'use server'`) using `createAuthActions` + `skipBrowserRedirect: true`, returning `{success, url?, error?}` to the client for controlled redirect.
  - **OAuth callback fix**: previously used `createServerClient` (read-only cookies) so session cookies could never be written. Now uses `createAuthActions` (full `CookieStore`) inside the `(auth)/callback` server page, then `redirect('/dashboard')`; `NEXT_REDIRECT` errors are re-thrown so Next's redirect propagates.
  - **Middleware type safety**: removed all `any` and `@ts-ignore`; typed `CookieStore` with a single commented `as CookieStore` cast justified by the SDK's overloaded `set?/delete?` signatures that can't be satisfied by a single-signature arrow.
  - **Design-token compliance**: rewrote login page and dashboard to use only tokens (`bg-background`, `bg-surface`, `bg-surface-secondary`, `bg-overlay-dark`, `border-border`, `text-text-primary/secondary/muted`, `bg-accent`, `text-accent-foreground`, `focus:ring-accent`). No raw Tailwind color classes or hex values remain.
  - **Brand icons**: `lucide-react` has no GitHub/Google marks — inlined FontAwesome-style GitHub SVG (496×512) and multicolor Google SVG (24×24) directly in the login page.
  - **Navbar split**: `Navbar.tsx` is now an async server component that reads session via `createInsforgeServer()`; client-only active-link highlighting extracted to `components/layout/NavbarNav.tsx` (`usePathname`).
  - **CTA auth-aware routing implemented**: `CTAButtons.tsx` now switches destination based on server-side session, resolving the previously deferred item.
  - Middleware protects `/dashboard`, `/profile`, `/find-jobs`; dashboard's redundant server-side redirect removed.
- **Feature 02 Auth — round-2 review fixes** — a second `/review` pass surfaced 10 more issues after the initial cleanup. Fixed 7, deferred 3 to `memory.md`:
  - **#1** `context/architecture.md` "InsForge Client Pattern" updated to `@insforge/sdk/ssr` with `cookies: cookieStore` shape, plus a `createAuthActions` example for cookie-writing flows.
  - **#2** `lib/insforge-server.ts` gained a JSDoc warning that `createServerClient` is read-only; cookie-writing auth must use `createAuthActions` inline in a Server Action or Route Handler.
  - **#3** Layout consolidation via route group `app/(app)/` — shared `layout.tsx` renders Navbar + main + Footer around all authed pages; dashboard moved from `app/dashboard/` to `app/(app)/dashboard/`.
  - **#4** OAuth `redirectTo` is now server-pinned via `NEXT_PUBLIC_APP_URL` or `headers()` inside `signInWithOAuthAction`. Client no longer supplies a redirect URL.
  - **#5** Added `--shadow-card` elevation token in `app/globals.css` `@theme` (Tailwind v4). Login card + dashboard card use the generated `shadow-card` utility instead of duplicated inline `shadow-[...]`. Documented in `context/ui-tokens.md`.
  - **#6** `useSearchParams()` in the login page wrapped in `<Suspense>` — silences Next 15/16 warning.
  - **#7** Logout converted from `POST /api/auth/logout` route handler to `signOutAction` Server Action that calls `revalidatePath('/', 'layout')` before `redirect('/login')`. Fixes stale router cache after sign-out. Navbar uses `<form action={signOutAction}>`. `app/api/auth/` removed.
  - **Deferred (see `memory.md`):** #8 callback error observability / request-ID, #9 `lib/env.ts` zod validator to replace `!` assertions, #10 dashboard `/profile` link 404 (expected until Feature 05).

---

## Notes

_Add notes here as the build progresses — workarounds, patterns, anything that differs from the context files._

- **Tech debt #9 resolved (2026-07-26):** Added `lib/env.ts` — zod-validated env, exported as typed `env`. All InsForge env access refactored from `process.env.X!` to `env.X` across `lib/insforge-client.ts`, `lib/insforge-server.ts`, `actions/auth.ts`, `proxy.ts`, `app/(auth)/callback/route.ts`. Installed `zod ^4.4.3`. Canonical env pattern documented in `code-standards.md`. Tech debt #8 (callback request-ID) and #10 (`/profile` 404) reassessed and deferred/no-action — see `memory.md`.
