## Context

See `proposal.md` (Why, and the source reconciliation). The requirements are in
`specs/company-research/spec.md` and `specs/job-details/spec.md`. This document covers how
they are met. Every number below was measured during `/architect` on 2026-10-23 with
throwaway probes (local Chrome, the InsForge gateway, real dev-DB rows), unless it says
otherwise.

These facts constrain the approach:

- **Stagehand v4 is not the API in our docs.** `Stagehand.create({ browser, model })`,
  `extract(instruction, schema)`, and every `Page` method is an async RPC (`await
  page.url()`). `model` takes either a provider name with an API key (no `baseURL`) or
  `{ generate }`, a callback the SDK runs in our process for every browser-side model
  call. `localBrowser.launch()` and `browserbase.launch({ apiKey, ...SessionCreateParams })`
  return the same `StagehandBrowser`. `browserbase.search({ query, numResults })` returns
  titled URLs.
- **Each `extract()` makes two `generate` calls**: the extraction, then Stagehand's own
  "Metadata" progress check. A `json_schema` request carries `responseFormat.schema`, a
  JSON Schema including `$schema`, which the gateway accepted as a tool's `parameters`.
- **The InsForge gateway is not OpenAI-compatible on the wire** (`/api/ai/chat/completion`,
  camelCase params, `{ text, tool_calls, metadata }` back). The SDK shims it. It drops
  `response_format`, so structured output means a forced tool call, as in
  `agent/matcher.ts`. Upstream now marks the endpoint deprecated; it still works.
- **Gateway 429s come in bursts.** Back-to-back runs hit "AI provider rate limit
  exceeded" on 3 of 6 runs; one retry after 2.5 s recovered every one seen.
- **Adzuna gives no employer domain.** `external_apply_url` never leaves `adzuna.com`
  (0 of 14), and `about_role` is a 500-character excerpt on all 55 saved rows.
- **`lib/env.ts`'s `serverEnv()` validates the Adzuna keys as one schema and throws.**
- **`components/job-details/` is fixed at five files** by `architecture.md`.
- **The route conventions** (`app/api/agent/find/route.ts`): HTTP 200 with
  `{ success: false, error }`, a session read via `createInsforgeServer()`, prerequisites
  before `checkAiRateLimit`, `getPostHogClient()?.capture(...)` with `distinctId: userId`,
  never `shutdown()`.

### Files in scope

**New:**
- `app/api/agent/research/route.ts`;
- `agent/research.ts`: the run (site lookup, reading, the deadline, synthesis, the
  dossier);
- `lib/stagehand.ts`: opening a Browserbase-backed Stagehand with the gateway bridge, and
  closing it.

**Modified:**
- `components/job-details/CompanyResearch.tsx` (becomes the client card);
- `app/(app)/find-jobs/[id]/page.tsx` (passes the job id and the parsed dossier);
- `lib/parse-job.ts` (parses `company_research` into a dossier or null);
- `types/index.ts` (`CompanyDossier`, `ResearchActionResult`, `Job.company_research`);
- `lib/ai-rate-limit.ts` (`agent_research`; `retryAfterPhrase` learns hours);
- `lib/env.ts` (a separate `browserbaseEnv()`);
- `agent/matcher.ts` (exports `skillKey`; no behaviour change);
- `lib/insforge-ai.ts` (`createAiClient` takes an optional timeout for D4's synthesis
  deadline; existing callers unchanged, added during apply);
- `proxy.ts` (added during apply, developer-approved scope expansion): the session refresh
  now runs for `/api` routes with a 180 s leeway, and the pass-through response is built
  after the refresh. See "Live verification (group 9)" below;
- `next.config.ts` (added during apply): `serverExternalPackages` for Stagehand, because
  Turbopack cannot bundle its `new URL("../", import.meta.url)`; and
  `outputFileTracingIncludes` for `dist/assets/stagehand-extension.zip`, which every
  Browserbase launch uploads with `createReadStream`, so nothing imports it;
- `package.json` / `package-lock.json`.

**Docs:** `context/library-docs.md`, `context/architecture.md`, `context/code-standards.md`,
`context/progress-tracker.md`, `context/ui-registry.md` (`/imprint`).

**Frozen:** `app/api/agent/find/**`, `agent/adzuna.ts`, the rest of `agent/matcher.ts`,
`components/find-jobs/**`, the other four `components/job-details/` files, the schema.
Changes to these are limited to one-line type or compile fixes, and only if a named verify
command fails.

## Goals / Non-Goals

**Goals:** one browser session per run, always closed; every model call through the
gateway; a dossier for every valid request inside 120 s; grounding enforced in code where
prompts were measured to fail; nothing charged or tracked for a request that never ran.

**Non-Goals:** concurrency between runs, caching research across users or jobs, partial
results streamed to the client, and anything the proposal lists under Non-goals.

## Decisions

### D1. Module boundaries

- **`lib/stagehand.ts`** knows Browserbase and Stagehand and nothing about research:
  `openBrowser(aiClient)` returns `{ stagehand, browser, page, close }`, and `close()`
  never throws. It owns the `generate` bridge (D2) because the bridge is how Stagehand
  is configured. `architecture.md` also listed `lib/browserbase.ts`; v4 bundles the
  Browserbase SDK and exposes `browserbase.launch`, so one module suffices and the doc is
  corrected.
- **`agent/research.ts`** exports `researchCompany(input) → CompanyDossier | null` and
  never throws. It owns the deadline, the site lookup, reading, synthesis and the
  code-set fields. It imports nothing from `components/` or `actions/`.
- **The route** owns HTTP, auth, ownership, prerequisites, allowance, persistence and
  analytics, exactly as the find route does.

*Alternative:* the whole run in the route. Rejected: the route would mix HTTP with
browser orchestration, against `architecture.md`'s `agent/` rule.

### D2. The gateway bridge

`generate(req)` maps a Stagehand request onto `aiClient.ai.chat.completions.create`:

- `systemPrompt` becomes a system message; each message's text parts are joined. Image
  parts are not expected for `extract` and are dropped with a counted log line.
- **`responseFormat` present** (a `json_schema` request): one tool named from
  `responseFormat.name` (sanitised to `[A-Za-z0-9_-]`, max 64), `parameters` =
  `responseFormat.schema`, `toolChoice: "required"`. The first tool call's arguments are
  parsed and returned as `{ role: "assistant", outputFormat: "json_schema",
  structuredContent, content: { type: "text", text: JSON } }`. No tool call, or
  unparseable arguments, throws, which Stagehand reports as a failed extract.
- **No `responseFormat`**: a plain call, returned as `outputFormat: "text"`.
- **`tools` present** (`act`/agent use, which this feature never makes): throws.
- Usage is mapped to `{ inputTokens, outputTokens, totalTokens }` from the gateway's
  camelCase.
- **One retry on a 429** after 2.5 s, if the remaining step budget allows. Anything else
  throws.
- Model `google/gemini-2.5-flash-lite`, `maxTokens: 2048`: the probes' configuration
  (4 of 4 sites).

The bridge's AI client is `createAiClient()`. Its SDK timeout is 120 s, so each browser
step's deadline comes from Stagehand's per-call timeout (D4), not from the client.

*Alternatives:* an OpenRouter key with Stagehand's built-in provider (rejected: a second
key and bill, against the gateway rule); a Google AI Studio key (rejected: see the
proposal); Browserbase's own model gateway (rejected: billed outside InsForge, and
unverified).

### D3. The Browserbase credential is its own accessor

`browserbaseEnv()` in `lib/env.ts`: its own schema (`BROWSERBASE_API_KEY`), lazily
validated and cached exactly like `serverEnv()`, but **not** in `serverEnvSchema`. Adding
the key there would make every job search throw while the key is absent. The route reads
it before the rate-limit check, and a missing key returns "Company research is
unavailable", with no charge and no event. `projectId` is optional in v4's session params
and is not read. Task 9 confirms that live.

### D4. The run and its deadline

All times are from the request's start (`t0`), passed in by the route.

```
t0 ─ open browser ─ find site ─ homepage ─ sub-pages ─┤75s├─ synthesis ─┤115s├─ save ─┤120s maxDuration│
```

- `BROWSE_DEADLINE_MS = 75_000`, `SYNTHESIS_DEADLINE_MS = 115_000`. Each step has a
  minimum budget (open 10 s, ownership check 8 s, homepage 15 s, sub-page 12 s). A step
  starts only if `now + minimum ≤ BROWSE_DEADLINE`, and gets a timeout of
  `BROWSE_DEADLINE − now` (Stagehand's `timeout` option on `extract`, `goto`'s timeout,
  and an `AbortSignal` on search).
- **The session is opened with `api_timeout: 120`** (seconds; the SDK minimum is 60), and
  closed in `finally`. If the function is killed, Browserbase ends the session itself.
- **Synthesis** gets a client whose SDK timeout is `SYNTHESIS_DEADLINE − now`. It retries
  once (on any failure) only if at least 20 s remain, mirroring `scoreJobs`' "skip the
  retry if the first took too long".
- **Any browser failure** (open, search, goto, extract) is caught at its step, counted,
  and the run moves on with what it has. Only a synthesis failure makes the run return
  `null`.

The constants live at the top of `agent/research.ts`, commented as calibration targets for
task 9.

### D5. Finding the site

1. **Search:** `browserbase.search({ query: "<company> official website", numResults: 5 })`.
   Results whose host is a known aggregator are discarded (job boards, `linkedin.com`,
   `wikipedia.org`, `crunchbase.com`, `glassdoor.com`, `indeed.com`, `adzuna.*`,
   `bloomberg.com`). The first result whose registrable domain contains a name token, or
   whose title does, becomes candidate 1.
2. **Guess:** the company name cleaned of legal suffixes (`Inc`, `LLC`, `Ltd`, `Corp`,
   `Co`, `Group`, `Holdings`), `&` → `and`, reduced to `[a-z0-9]`: `https://www.<slug>.com`.
3. **Ownership check**, in the session's page, for at most two candidates: `goto`, then
   one `evaluate` returning the final URL, `<title>`, `og:site_name` and the first 2,000
   characters of body text. **Rejected** when the final host is a parking or marketplace
   host (`sedo`, `dan.com`, `afternic`, `godaddy`, `hugedomains`, a `ww<digits>.` prefix),
   or the text matches for-sale phrasing ("domain is for sale", "buy this domain", "this
   domain may be for sale", "parked"). **Accepted** when a name token of 3+ characters
   appears in the final host, the title or `og:site_name`, or the host's label equals the
   slug. The last case covers Allen Control Systems, whose title is "ACS".
4. Nothing accepted → no website research (thin).

Name tokens come from the cleaned name, minus stop words (`the`, `and`, `of`, `inc`).
`.io` / `.ai` / `.app` guesses were measured to recover only Tetrate, which search should
find, so they are left out to keep two checks inside the budget.

*Alternative:* the gateway's `webSearch` option. Rejected: roughly $0.02 a search
(estimated, not verified), about 3× a whole run.

### D6. Reading the site

- **Homepage**: `extract` with the build plan's homepage instruction, minus link-finding,
  plus "judge whether this is a staffing or recruiting firm". The schema is `oneLiner`,
  `productSummary`, `signals[]`, `isStaffingOrRecruitingFirm: boolean`. **Empty** means
  `oneLiner` and `productSummary` are both empty after trimming, or equal
  (case-insensitive) to `null`, `n/a`, `none` or `undefined`. Measured: Robert Half
  returned the string `"null"`. An empty homepage means thin research, even if the flag is
  set.
- **Links**: one `evaluate` returning every `a[href]` with its text. Kept: `http(s)`,
  same registrable domain, not the homepage itself, de-duplicated on origin + path without
  a trailing slash. Classified by path or text: about (`about|company|mission|who-we-are`),
  engineering (`engineering|tech|developers?`), blog (`blog|news|press|stories`), product
  (`product|platform|solutions?`). Picked: the first of each kind in that order, at most
  three. Careers, team and unclassified links are not read.
- **Sub-pages**: the build plan's sub-page instruction and schema (`keyPoints`,
  `technologies`, `valuesOrCulture`, `notable`).
- **Staffing firm**: when the flag is true, no links are read. `postedByRecruiter` comes
  from the flag. With no homepage read it is `false`; the prompt still handles
  "our client" wording (D7).
- **Sources**: the final URL of each page successfully extracted, in reading order.

*Alternative:* the model picks links (the build plan's `pageLinks`). Rejected on
measurement: see the proposal.

### D7. Synthesis

- `google/gemini-2.5-flash`, temperature 0.4, `maxTokens: 2048`, one forced tool call
  `record_dossier` with the eight written fields required: `companyOverview`,
  `techStack[]`, `culture[]`, `whyThisRole`, `yourEdge[]`, `gapsToAddress[]`,
  `smartQuestions[]`, `interviewPrep[]`.
- **System prompt**: the build plan's, plus the rules measured to matter:
  - the posting is a 500-character excerpt ending mid-sentence; claim nothing it lacks;
  - `techStack` and `culture` list only what the research or the excerpt states; the
    matched and missing skills describe the candidate and are not evidence of the
    company's stack; leave a list empty rather than pad it;
  - when POSTED BY RECRUITER is yes, the recruiter is not the employer; say the employer
    is undisclosed; take stack and culture only from the excerpt; aim questions at the
    recruiter;
  - wording such as "our client" or "confidential" in the excerpt means the employer is
    undisclosed, even when the flag is no.
- **User prompt**: `COMPANY RESEARCH` (homepage and page extracts, without the flag),
  `POSTED BY RECRUITER: yes|no`, `JOB POSTING` (title, company, excerpt, matched and
  missing skills labelled as the candidate's), `CANDIDATE PROFILE` (current title,
  years, level, skills, work history). No contact details, name, salary expectation or
  education are sent.
- **Validation**: the tool arguments are parsed with zod. Strings are trimmed, list
  entries trimmed with empties dropped, and a missing field or a wrong type means "no
  reply" (retry or fail). Several tool calls: the first that validates wins.
- **`techStack` filter**: an entry survives only if its `skillKey` is a substring of the
  `skillKey` of the research text plus the excerpt (all extracted strings joined).
  `skillKey` moves from private to exported in `agent/matcher.ts`, unchanged. Only
  removes, never adds.
- **Code-set fields**: `sources` (D6), `postedByRecruiter` (D6), `researchedAt` (ISO
  string, set when the dossier is built).

Measured: 3.4–5.5 s and 516–899 output tokens per call; about $0.002–0.003. With the
tightened prompt, the recruiter case was clean 2 of 2. The Tetrate stack leaked the
matched skills 2 of 2, which is exactly what the filter removes.

**Found in apply (task 4.5, the real run end to end on local Chrome), and fixed:**
- **Navigation waits for `load`, not `domcontentloaded`.** roberthalf.com renders in the
  browser: 20 characters of body text at DOMContentLoaded, 2,306 at load. The earlier
  event made its homepage read as empty, so the staffing flag never fired. That is the
  recruiter behind 3 of the 55 saved jobs.
- **A staffing firm's homepage research is withheld from synthesis and from grounding.**
  Given it, the model spent the overview on the recruiter (rankings, placement counts)
  and never said the employer is undisclosed (2 of 2). The page is still a source, since
  it was read.
- **The undisclosed employer is guaranteed in code.** If a recruiter dossier's overview
  does not say the employer is not disclosed, a sentence saying so is prepended.
- **For a staffing firm, `culture` passes the same grounding filter as `techStack`**,
  against the posting only (one run listed the candidate's "Agile").
- **Two prompt rules added:** credit the candidate only with skills in their profile
  (one run credited AWS, Azure and Kubernetes "from your skill set"; 0 of 3 after the
  rule); never say the candidate meets requirements the excerpt does not state.
- **Not fixed, measured:** free-text edges still say the candidate's React/Node "aligns
  with the technologies Tetrate uses" in 3 of 4 runs. That is a company claim the
  research does not support, and the code filter cannot reach prose. It is carried to
  `/feature-review`.
- Re-measured after the fixes: synthesis 6.1–6.7 s, 1,109–1,354 output tokens (cap 2,048);
  a full Tetrate run (homepage plus 3 pages) took 26.6 s on local Chrome.

### D8. Route order

1. Parse `{ jobId }`; `z.uuid()` failure → `NOT_FOUND_ERROR`.
2. Session (`createInsforgeServer`, `getCurrentUser`) → `AUTH_ERROR`.
3. Job: `.from("jobs").select("*").eq("id", jobId).eq("user_id", userId).limit(1)` →
   no row `NOT_FOUND_ERROR`; error or a row `parseJobRow` rejects `SERVICE_ERROR`.
4. Profile: as in the find route → `NO_PROFILE_ERROR` / `INCOMPLETE_PROFILE_ERROR`.
5. `browserbaseEnv()` throws → `UNAVAILABLE_ERROR`.
6. `checkAiRateLimit(agent_research)` → refusal with `retryAfterPhrase`.
7. `recordAiCall(agent_research)`. The run starts here, so it is charged here (spec:
   "consumes when it starts").
8. `researchCompany({ job, profile, t0, aiClient })` → `null` → `RESEARCH_ERROR`
   ("Company research failed. Please try again.").
9. `.update({ company_research: dossier }).eq("id", jobId).eq("user_id", userId)`. An
   error → `SERVICE_ERROR`, and the dossier is not returned, because the response must
   not show what a reload would not.
10. `capture(userId, "company_researched", { userId, jobId, company })`, guarded, never
    awaited into failure.
11. `{ success: true, dossier }`.

`export const maxDuration = 120`. The body is `{ jobId }` only; the company and the URL
are never taken from the client. An unexpected throw anywhere is caught at the top level,
logged, and returned as `SERVICE_ERROR`; `researchCompany` closes its own session.

### D9. Dossier type and parsing

`CompanyDossier` in `types/index.ts`: the eight written fields, plus `sources: string[]`,
`postedByRecruiter: boolean`, `researchedAt: string`. `Job.company_research` becomes
`CompanyDossier | null`. `parseCompanyDossier(value)` in `lib/parse-job.ts`, used by
`parseJobRow`, returns null for anything not matching the shape, and logs once that a
stored value was malformed. The page then shows the empty state, so a bad row can be
re-researched rather than breaking the page. `ResearchActionResult` is
`{ success: true; dossier } | { success: false; error }`.

### D10. Allowance

`AI_ROUTE.agentResearch = "agent_research"`, `LIMITS.agent_research =
{ windowSeconds: 86_400, max: 15 }`, with a comment giving the arithmetic: about $0.006–0.009
a run, so a full allowance is about $0.14 a day per account against the $1 monthly credit,
and it also bounds Browserbase hours. `retryAfterPhrase` gains an hours branch at 120
minutes and over ("in about 5 hours"). Existing routes cannot reach it, since their windows
are an hour, so their messages are unchanged.

### D11. Logging instead of `agent_logs`

`researchCompany` builds one outcome record and logs it once, at info level, on finish:
which site source won (search, guess, none), candidates rejected and why (parked,
unreachable, not owned), pages read, steps skipped by the deadline, 429 retries, staffing
flag, techStack entries filtered, synthesis attempts and duration. These are counts and
enums only: no URLs beyond the company's chosen host, no page text, no profile data.
Errors are logged at error level, tagged `[agent/research]`.

### D12. The card

`CompanyResearch.tsx` becomes `"use client"`. It still counts as one of the five files.
Props: `jobId`, `company`, `initialDossier: CompanyDossier | null`. State: `dossier`,
`status` (`idle | running | error`), `message`. A `useRef` in-flight guard is set before
`fetch`, because `disabled` lands a render too late (Feature 08's rule). `fetch("/api/agent/research",
{ method: "POST", body: { jobId } })`, then `result.success` sets the dossier, and
otherwise the message is shown and any earlier dossier kept. A `role="status"` region
carries "Researching…" and the result. Relative age uses the same helper as Date Found.
Sources go through `safeExternalUrl`, `target="_blank" rel="noopener noreferrer"`, with
an sr-only "opens in a new tab". Sections in the spec's order; an empty list says
"Not stated".

**Visual decisions are not made here.** In-flight, dossier layout, the recruiter and
no-website notices, and the error state go through `/impeccable shape` (task 6.1) against
`job-details.png` and `ui-registry.md` before any markup. Tokens only.

### D13. Docs reconciliation

- `library-docs.md`: replace the v3 Stagehand snippets with the v4 shape (D1–D2), fix
  `timeout` → `api_timeout`, delete "Do not add `maxDuration`…" and the stray "Replace the
  existing… with this:" line, and replace "Model is always `gpt-4o`" and the 800-token /
  0.3 notes with D7's measured values.
- `architecture.md`: `lib/stagehand.ts` only (no `lib/browserbase.ts`), and the
  `agent_logs` invariant reworded to D11.
- `code-standards.md`: `logAgentError` marked as not existing, pointing to D11;
  `BROWSERBASE_PROJECT_ID` removed from the env table if task 9 confirms it is unneeded.
- `progress-tracker.md`: the decision entry, including the InsForge chat endpoint's
  deprecation as a project-wide open question.

### Live verification (group 9, 2026-10-23, over Browserbase)

- **Session expiry, fixed in `proxy.ts` (developer decision).** A run's synthesis failed
  with 401 "Invalid token" 76 s in: the access token in the cookie (lifetime ≈ 15 min)
  expired mid-run. The proxy's matcher excluded `/api`, so no API route ever refreshed
  the session; any AI route would fail the same way once its token expired. Two fixes:
  - the matcher now includes `/api`, with a 180 s leeway, more than the 120 s
    `maxDuration`;
  - the pass-through response is built after `updateSession`. Next copies request
    headers at construction (proved in a Node check: built before, the downstream
    request carried `OLD`; built after, `NEW`), so the old order would have handed the
    route the expiring token even on the request that refreshed it.

  Verified with a forced refresh on every request: `POST /refresh 200` in InsForge's log,
  and the page and API route both authenticated.
- **429 backoff replaces D2's single retry (developer decision).** The 429s come from
  upstream OpenRouter (`_OpenRouterProvider … rate limit exceeded`) in bursts, and
  recovery took ~10–20 s. The bridge now waits 2.5 s, 5 s, then 10 s, never starting a
  wait that would end past the browsing deadline (`retryUntil`). A synthesis that failed
  on a 429 pauses 5 s before its retry, if ≥ 20 s would remain. Live: backoff saved one
  burst and lost one longer than 17.5 s (Avoca). In both bursts the **flash** synthesis
  succeeded seconds after **flash-lite** was limited, which suggests the upstream limit is
  per model. A flash fallback on 429 is a candidate follow-up, not built.
- **Timings (five runs):** opening 4.8–5.1 s, lookup 1.8–6.6 s, homepage or sub-page
  5–11 s (29–30 s during a 429 burst), synthesis 3.8–7.5 s. Totals 32.8–80.6 s;
  browsing overran 75 s by ~1.3 s twice. The constants stand. `stepsMs` was added to
  the outcome log for this.
- **Site lookup (24 names):** 22 accepted (21 by search, 1 by guess), 21 of them
  correct, against 13 of 24 for the guessed domain alone. One wrong company: "Picnic
  Delivery" matched a UK caterer whose title carries the whole name. Not found: 4C
  Insights (defunct) and Jenner & Block (`jenner.com` answers Browserbase with 403).
- **Staffing flag:** 6 of 7 recruiters flagged and 0 of 11 non-recruiters. The miss is
  Jobot, whose homepage presents a job-search platform.
- **Failure paths:** a double click gave 1 row and 1 event. No site gave 0 sources and
  1 event. A recruiter gave the notice and 1 page read. Leaving the page mid-run still
  saved the dossier and sent the event. A forced synthesis failure showed a plain message,
  sent no event, and kept the earlier dossier (identical hash). Rows rose by exactly the
  runs started; events, by exactly the dossiers saved.
- **Recorded, not fixed (developer decision):** the Picnic and Jobot misses; Stagehand's
  noisy `[stagehand] ERROR CDP … Frame … not found` lines on pages with iframes (not
  fatal); and a no-website overview that restates the posting without saying it is
  inferred (grounded: every claim is in the excerpt).

### Feature review (task 10.1)

An independent read-only reviewer plus a live attack pass found 16 issues: 0 Critical, 6
Important, 10 Minor. The developer triaged the six Important ones to be fixed, and each
was re-verified.

- **A `%` link discarded the homepage already read** (`decodeURIComponent` threw a
  `URIError`). It now decodes safely, and `gather()` writes into a result object the
  caller owns, so whatever was read before an unexpected throw survives it. Verified by
  the helper cases, a run case (a malformed anchor list keeps the homepage), and a red run
  on the pre-fix code.
- **The tech-stack grounding matched substrings** ("React" in "actively", "AWS" in "laws",
  and JSON key names counted as evidence). It now matches runs of 1–6 whole words, built
  from research values only. 13 cases pass, including NodeJS ↔ Node.js, CI/CD,
  Envoy-based and React's; the pre-fix code fails 8 of them.
- **Closing the browser had no time limit**, and synthesis waited on it. It is now bounded
  at 5 s and flagged as `closeTimedOut` in the outcome log. A close that never resolves
  now yields a dossier in about 5 s; the red copy hangs forever.
- **The awaited PostHog flush could cross `maxDuration`.** It now runs in `after()`,
  bounded to 10 s, after the response. Live: events still arrive (15 of 15 expected).
- **Simultaneous requests could exceed the allowance.** `reserveAiCall` inserts the row
  first, then proceeds only if it is among the first `max` rows by (created_at, id). Live,
  with 14 rows in the window and 3 simultaneous requests: exactly 1 ran and 2 were refused.
  A loser keeps its row, because there is no delete policy.
- **Browser Back restored the pre-research page**, offering a second paid run. The card
  calls `router.refresh()` after a successful run. Live: research, then Back to Jobs,
  then Back now shows the dossier.

**Open, not fixed (Minor, per triage):**
- names containing "&" (AT&T, J&J);
- domain sellers read as parked;
- hosted careers pages (`*.bamboohr.com`) accepted as the company site;
- off-site redirects and missing two-part country domains (`com.sg`);
- `inspect`/`anchors` not deadline-gated;
- the spec copy mismatches (the two-minute copy during a re-run; Sources disappearing
  when empty);
- failure reasons not logged;
- `response.ok` not checked in the card;
- the save not confirming a row changed;
- `JSON.parse` assigned to a typed variable in the bridge.

**Open questions:** whether InsForge rotates refresh tokens (which could log a user out
during a long run); extensions left behind when a function is killed; search not using an
`AbortSignal` as D4 promised.

## Risks / Trade-offs

- **[Browserbase Search hit rate, cost and plan limits are unmeasured]** → Task 9
  measures it on the 24 names from planning; the guessed domain still covers about half.
  If search is unavailable on the plan, the run degrades to guess-then-thin, which the
  spec already allows.
- **[The `generate` bridge has only run against local Chrome]** → Task 9's first live run
  checks it over a Browserbase session, plus Stagehand's runtime-compatibility check
  (`StagehandRuntimeIncompatibleError`) with the pinned 4.2.0.
- **[The staffing flag was judged on 2 companies]** → Task 9 runs it on the 24 known
  names, which include about 10 recruiters.
- **[The `skillKey` substring filter can keep a short false positive]** ("Go" inside
  "Google") → Accepted. It only ever removes, and the failure it targets (the candidate's
  whole skill list) is long names.
- **[Overwriting a good dossier with a thinner one]** → Accepted. Researching again is
  deliberate, and the card shows the sources and the "written from the posting" notice.
- **[A 75 s wait on one button]** → An in-flight status, the "up to about two minutes"
  copy, and the run continuing server-side if the user leaves (task 9 verifies it).
- **[The deprecated gateway endpoint]** → Every gateway call in this feature goes through
  `generate` or one synthesis call, so moving later touches two call sites.
- **[Prompt-only rules for culture]** → Measured clean for flash on the recruiter case
  (2 of 2). Culture is phrases, so no code filter. Task 9 re-checks.

## Migration Plan

No schema change. Deploy: add `BROWSERBASE_API_KEY` to the environment; until then the
button returns "Company research is unavailable" and nothing else changes. Rollback:
revert the commit. Saved dossiers stay in `jobs.company_research` and are ignored by the
previous card.

## Open Questions

- Does the Browserbase free plan allow `search`, and with what limits? Answered by the
  developer's dashboard and task 9. It changes only which branch of D5 runs.
- Should the 75 s / 40 s split shift after live timings? A constant change, in task 9.
