# Memory — Feature 13 Company Research Agent

Last updated: 2026-10-23

## What was built

Feature 13 is done. OpenSpec change `add-company-research-agent` went through
`/architect` + explore + propose, then apply, live verification, `/feature-review`
(6 Important findings fixed) and archive to
`openspec/changes/archive/2026-10-23-add-company-research-agent/`. That folder also
holds `shape-brief.md`. Its `design.md` records every measurement and decision, and
`context/progress-tracker.md` has the Feature 13 entry.

There is a new main spec, `openspec/specs/company-research/spec.md`, with 13
requirements. In `job-details`, "The company research card before research exists"
was replaced in place by "Company research on the details page".

- **New:**
  - `app/api/agent/research/route.ts`;
  - `agent/research.ts` (the run: site lookup, reading, deadline, synthesis, grounding);
  - `lib/stagehand.ts` (Browserbase + Stagehand, plus the `generate` bridge to the
    InsForge gateway with 429 backoff).
- **Modified:**
  - `components/job-details/CompanyResearch.tsx`, now the page's one client component;
  - `app/(app)/find-jobs/[id]/page.tsx` (passes `withSafeSources(dossier)`);
  - `lib/parse-job.ts` (`parseCompanyDossier`);
  - `types/index.ts` (`CompanyDossier`, `ResearchActionResult`);
  - `lib/ai-rate-limit.ts` (`agent_research` at 15 per 24 h, `reserveAiCall`, an hours
    branch in `retryAfterPhrase`);
  - `lib/env.ts` (`browserbaseEnv()`, a separate schema);
  - `lib/insforge-ai.ts` (`createAiClient(timeoutMs)`);
  - `agent/matcher.ts` (exports `skillKey`);
  - `proxy.ts` (session refresh now covers `/api`);
  - `next.config.ts` (`serverExternalPackages`, and file tracing for the extension zip);
  - `package.json`: `@browserbasehq/stagehand` pinned at exactly `4.2.0`.
- **Docs:**
  - `context/library-docs.md`: the Stagehand v4 section and the research pattern were
    rewritten;
  - `context/architecture.md` and `context/code-standards.md` reconciled;
  - `context/ui-registry.md` has entries for the card's new patterns.

## Decisions made

- **All model calls go through the InsForge gateway.** Stagehand v4's
  `model: { generate }` callback runs browser-side calls in our process. There is no
  OpenAI or OpenRouter key. A free Google AI Studio key was rejected: its terms forbid
  personal data, and EEA apps must use paid services.
- **Models:** browsing uses `gemini-2.5-flash-lite`; synthesis uses `gemini-2.5-flash`
  at temperature 0.4 with 2,048 tokens.
- **Browserbase only, one code path.** Only the API key is needed; no project id.
- **The Adzuna redirect is dropped** (it never leaves `adzuna.com`). Browserbase Search
  runs first, then a guessed domain, each behind an in-browser ownership check. Links
  are picked in code, never by the model.
- **Staffing firms:** the homepage extract flags them. Code sets `postedByRecruiter`,
  sub-pages are skipped, and the recruiter's research is withheld from synthesis. Code
  guarantees the "employer not disclosed" sentence and filters culture against the
  posting.
- **Grounding in code:** the tech stack keeps only whole-word matches (runs of 1–6
  words) from research values or the posting.
- **Budget:** browsing stops at 75 s and synthesis ends by 115 s, within
  `maxDuration = 120`. The session's `api_timeout` is 120, and closes are bounded at 5 s.
- **Allowance:** 15 runs per rolling 24 h. `reserveAiCall` inserts first, then proceeds
  only if the row is among the first 15. A loser keeps its row.
- **Analytics:** `company_researched` is captured in the route and flushed in `after()`,
  bounded to 10 s.
- **`agent_logs` stays unwritten.** Its `run_id` points at search runs, so research
  logs a counts-only outcome record (`[agent/research] outcome`, with `stepsMs`).

## Problems solved

- **API routes never refreshed the session.** `proxy.ts` excluded `/api`, so a token
  (lifetime ≈ 15 min) could expire mid-run and the AI calls failed with 401 after the
  run was charged. Every AI route had this latent bug. The proxy now covers `/api` with
  a 180 s leeway, and builds `NextResponse.next()` after `updateSession`, because Next
  copies request headers when the response is built.
- **Upstream OpenRouter 429s come in bursts**, with recovery around 10–20 s. The bridge
  backs off 2.5, 5 and 10 s within the deadline. A synthesis that hits a 429 pauses 5 s
  before its retry.
- **roberthalf.com renders in the browser**, so navigation waits for `load`, not
  `domcontentloaded`.
- **Turbopack can't bundle Stagehand**, hence `serverExternalPackages`. Each launch
  uploads `dist/assets/stagehand-extension.zip`, so it is traced explicitly.
- **A client component serialises its props into the page HTML.** Unsafe URLs must be
  filtered on the server before they are passed down (`withSafeSources`).
- **The client router cache served the pre-research page on Back.** The card calls
  `router.refresh()` after a successful run.
- **A `%` in a link made `decodeURIComponent` throw.** It now decodes safely, and
  `gather()` writes into a result object the caller owns.

## Current state

- Lint, `tsc`, build and `openspec validate --all --strict` (5 specs) all pass.
  Committed together with this file. Nothing is deployed.
- **Live runs over Browserbase:** totals of 32.8–80.6 s; 21 of 24 sites correct; the
  staffing flag caught 6 of 7 recruiters with 0 of 11 false positives; all 19 sessions
  `COMPLETED`.
- **Dev DB:** the review and verification runs wrote real dossiers on about 16 jobs and
  real `ai_usage` rows. Today's `agent_research` window is full (17 rows), so live
  research is refused until about 2026-10-24 20:00.
- **Open Minor findings** (in the archived `design.md` and the tracker):
  - names containing "&" (AT&T) fail ownership;
  - domain sellers read as parked;
  - hosted careers pages (`*.bamboohr.com`) pass as the company site;
  - off-site redirects and `com.sg`-style domains;
  - `inspect`/`anchors` not deadline-gated;
  - two spec-copy mismatches (the two-minute copy during a re-run; Sources hidden when
    empty);
  - failure reasons not logged;
  - `response.ok` not checked in the card;
  - the save doesn't confirm a row changed;
  - an untyped `JSON.parse` in the bridge.
- **Measured limitations, kept:**
  - "Picnic Delivery" matches a UK caterer;
  - Jobot isn't flagged as a staffing firm;
  - "your edge" prose sometimes claims the candidate's stack matches the company's;
  - 429 bursts longer than 17.5 s still lose pages.

## Next session starts with

Feature 14, the Dashboard Page with full UI and mock data: `/opsx-explore` or
`/opsx-propose` with `/architect`. Read the Feature 14 section of `context/build-plan.md`
and `context/designs/dashboard.png`. Feature 15 counts "Companies Researched" from
`jobs.company_research IS NOT NULL`, Feature 16 shows "Researched X" from
`researchedAt`, and Feature 17 charts `company_researched`.

Optional follow-ups worth offering:
- a `gemini-2.5-flash` fallback in the bridge on flash-lite 429s (flash answered while
  flash-lite was limited, in both bursts);
- the Minor findings;
- `reserveAiCall` for the other AI routes, which still check, then record.

## Open questions

- **Does InsForge rotate refresh tokens?** If so, the proxy refreshing at the start of a
  long `/api` request could make a concurrent request reuse a stale refresh token and
  sign the user out. Three simultaneous refreshes with one token all returned 200. A
  delayed reuse is untested.
- **Are uploaded Stagehand extensions left behind** when a function is killed mid-run?
- **The InsForge chat endpoint is deprecated upstream (project-wide).** InsForge
  recommends calling OpenRouter directly. Research's `generate` bridge is the single
  place to change.
- **Carried over:**
  - the load-failed card has never rendered;
  - another user's job has not been tested live;
  - `ai_usage` retention is unhandled;
  - only four markets are searched;
  - search reads only Adzuna's first page.

## Testing notes

- **Sign in first.** Signing in is the developer's job; never automate it. A restart of
  the preview server can sign the pane out.
- **Allowance window:** to re-test live, back up today's `agent_research` rows, shift
  their `created_at` back 25 h, test, then restore them from the backup and compare a
  `md5(string_agg(id || created_at))` hash.
- **Browserbase sessions:** list them with a scratchpad script on `@browserbasehq/sdk`
  (`bb.sessions.list()`). Every session should read `COMPLETED`.
- **Production check with env overrides:** add a temporary `.claude/launch.json` config
  running `npx next start -p 3001` with an `env` block (cookies are shared across
  localhost ports), then remove it. Two `next dev` servers can't run together, because
  Next 16 locks the dev folder.
- **Tests outside Next:** use `jiti` with `alias: { "@": "D:/web/job_pilot" }` and
  `--env-file=D:/web/job_pilot/.env.local`. Plain Node can import `.ts` files that have
  no `@/` imports.
- **Pane quirks:**
  - `javascript_tool` times out at 45 s, so start long runs as a background promise on
    `window` and poll;
  - a click fired immediately after `navigate` can land before hydration;
  - read the server's `[agent/research] outcome` lines with `preview_logs`.
- PostHog ingestion lags 10–30 s; verify counts with `execute-sql` on `events`.
- `context/` docs are CRLF; `openspec/` and `memory.md` are LF.
- Never print `.env.local` values. Never click Save Profile while testing.
