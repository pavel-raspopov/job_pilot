## Why

The job details page has a Company Research card that can only say no research exists.
The product promise is that JobPilot "researches each company so the user arrives at every
application fully informed", and Feature 13 is where that happens: one click browses the
employer's public site and turns it, the posting and the user's profile into a briefing
written for this candidate and this role. It is the last feature of Phase 4, and Phase 5's
"Companies Researched" stat, recent activity and research chart all read what it writes.

## What Changes

- **A Research Company button** on the details page's research card, a real in-flight
  button that cannot be pressed twice, and the card renders the resulting dossier.
- **A new endpoint, `POST /api/agent/research`**, which for one of the user's own jobs:
  - finds the company's site: a web search first, then a guessed domain, each accepted only
    if the page loaded in a real browser belongs to the company (a parked or for-sale
    domain, or another company's site, is rejected);
  - reads the homepage, which also judges whether the company is a staffing firm;
  - unless it is a staffing firm, reads up to three of the site's own pages, chosen by code
    from the homepage's links (about, engineering, blog, product);
  - stops browsing at a fixed deadline and writes the dossier with whatever was gathered;
  - writes the dossier with a model through the InsForge AI gateway, then saves it to
    `jobs.company_research`, overwriting any earlier one.
- **The dossier always comes back for a valid request.** When no site is found or the
  browser fails, it is written from the posting and the profile alone and says so.
- **Staffing-firm postings are handled honestly.** About 24 of the 55 saved jobs were
  posted by recruiters who do not name the employer. Their dossier says the employer is
  not disclosed and never presents the recruiter's culture or stack as the employer's.
- **Grounding is enforced in code, not only in the prompt.** The tech stack keeps only
  entries that appear in the research or the posting; the sources are the pages actually
  read; the model never writes either.
- **Research is rate limited per user** (15 runs per rolling 24 hours) and sends the
  approved `company_researched` analytics event once per saved dossier.

### Source reconciliation (`/architect`, decided 2026-10-23)

| Conflict | Resolution |
|---|---|
| `build-plan.md`: derive the homepage by following the Adzuna redirect with `fetch` and stripping the subdomain. | **Dropped.** 0 of 14 real redirects left `adzuna.com`: `/land/ad` links 303 to Adzuna's own details page or a 404, and `/details` links are Adzuna pages. A web search plus a guessed domain, both behind an ownership check, replaces it. |
| `build-plan.md`: the homepage extract returns `pageLinks` chosen by the model. | **Links are chosen by code.** Typed as plain strings, the model returns element ids; typed as URLs, one non-link pick fails the whole extract (3 of 7 runs). Reading the page's anchors is deterministic and passed 4 of 4 sites. |
| `build-plan.md` / `library-docs.md`: "GPT-4o", temperature 0.4 vs 0.3, `maxTokens` 800; `architecture.md` / `library-docs.md`: Stagehand's own OpenAI client with a placeholder model. | **`google/gemini-2.5-flash` through the InsForge gateway, temperature 0.4, `maxTokens` 2048.** Stagehand v4 has no `baseURL`; its `model: { generate }` callback runs every browser-side model call in our process. 800 tokens would have cut off 5 of 6 measured replies. A direct Google AI Studio free key was rejected: its terms forbid personal data on unpaid quota and require paid services for apps serving EEA users. |
| `library-docs.md`: "do not add `maxDuration`; Browserbase runs independently". | **Wrong for this design.** The route waits for every browser-side model call, so it sets `maxDuration = 120` and runs on a deadline. |
| `build-plan.md`: a 9-field dossier. | **9 + 2 code-set fields:** `postedByRecruiter` (the card's undisclosed-employer notice) and `researchedAt` (Feature 16's "Researched X — time ago"; `jobs` has no research timestamp). |
| `architecture.md` / `code-standards.md`: every Stagehand failure is logged to `agent_logs`. | **Deferred again.** `agent_logs.run_id` is required and points at `agent_runs`, which Feature 16 reads as search history; a research run must not create one. Outcomes are logged as counts on the server, and the docs are corrected. |
| `job-details.png` draws the button in the card header and only the empty state. | **Followed for the empty state.** In-flight, dossier, staffing-firm and error states are not drawn: `/impeccable shape` before the UI tasks. |

### Language agreed

- **Research run**: one press of Research Company, producing one dossier and consuming one
  unit of the research allowance. Researching again overwrites the dossier.
- **Dossier**: the nine written fields plus `postedByRecruiter` and `researchedAt`, both
  set by code. An empty source list means no website was read.
- **Company site**: the first candidate (search result, then guessed domain) that passes
  the ownership check in the browser.
- **Thin research**: no site passed, or the homepage yielded no real summary (`"null"`,
  empty and whitespace count as nothing). The dossier is written from the posting and the
  profile and says what is inferred.
- **Staffing firm**: the homepage extract judged that the company's main business is
  placing candidates with client employers. Sub-pages are skipped, and the dossier treats
  the employer as undisclosed.

## Capabilities

### New Capabilities

- `company-research`: researching the company behind one saved job, covering access and
  prerequisites, the rate limit, finding and verifying the company's site, what is read,
  the time budget, staffing-firm postings, the dossier's contents and grounding, saving,
  analytics, failures, and credential handling.

### Modified Capabilities

- `job-details`: "The company research card before research exists" is **replaced** by
  "Company research on the details page", which adds the Research Company button, its
  in-flight and failure states, and the dossier's presentation. It is a removal plus an
  addition rather than a MODIFIED block, because its scenario "contains no button" now
  contradicts the product and OpenSpec cannot drop a single scenario from a modified
  requirement.

## Impact

**New:**
- `app/api/agent/research/route.ts`;
- `agent/research.ts` (the run) and the gateway bridge and site lookup it uses;
- a client Research Company control inside `components/job-details/`.

**Modified:**
- `components/job-details/CompanyResearch.tsx` (renders the dossier);
- `app/(app)/find-jobs/[id]/page.tsx` (reads `company_research`);
- `lib/ai-rate-limit.ts` (`agent_research`), `lib/env.ts` (`serverEnv()` gains the
  Browserbase key), `types/index.ts` (the dossier type).

**Schema:** none. `jobs.company_research jsonb` exists since migration `001`.

**Dependencies:** `@browserbasehq/stagehand` pinned at exactly `4.2.0`. It brings
`@browserbasehq/sdk`, and its `zod` is the `4.4.3` the app already uses.

**Docs:** `context/library-docs.md` and `context/architecture.md` (Stagehand v4 API,
`api_timeout`, `maxDuration`, `agent_logs`, the stale "Replace the existing…" note),
`context/code-standards.md` (`logAgentError`), `context/progress-tracker.md` (the InsForge
chat endpoint is deprecated upstream; recorded as a project-wide question),
`context/ui-registry.md` via `/imprint`.

### Human gates

- **`BROWSERBASE_API_KEY`** in `.env.local` (Browserbase dashboard → Settings → API Keys).
  The developer adds it; only its name is ever checked. Until it exists, lint and build
  are the only verification, and no end-to-end claim is made.
- **Browserbase free-plan limits** (concurrent sessions, browser hours) are read from the
  dashboard by the developer; they were not verified in planning.
- **The click-through needs a signed-in Browser pane.** Signing in is the developer's job.

## Non-goals

- Following the Adzuna redirect, or reading Adzuna's pages for the employer.
- Guessing the hidden employer behind a staffing-firm posting.
- Writing to `agent_logs`, creating `agent_runs` rows for research, or any migration.
- Moving the app's AI calls off the InsForge chat endpoint to OpenRouter.
- A local-Chrome fallback for development.
- A background job, polling, or progress streaming.
- Dashboard use of research (Features 15–17).
- A test framework. Verification is `npm run lint`, `npm run build`,
  `openspec validate --all --strict`, and a live run once the key exists.
