## 1. Dependency and credential

- [x] 1.1 Install `@browserbasehq/stagehand` at exactly `4.2.0` (no caret in
  `package.json`). Verify that `npm ls @browserbasehq/stagehand zod` shows `4.2.0` and a
  single deduped `zod@4.4.3`, and that `npm run build` still passes.
- [x] 1.2 Add `browserbaseEnv()` to `lib/env.ts` with its own schema
  (`BROWSERBASE_API_KEY`), lazily validated and cached like `serverEnv()`, and **not**
  added to `serverEnvSchema` (design D3), with a docblock saying why. Verify with
  `npx tsc --noEmit` and `npm run lint`, and confirm by reading the diff that
  `serverEnvSchema` is unchanged.

## 2. Shared pieces

- [x] 2.1 In `lib/ai-rate-limit.ts`, add `agentResearch: "agent_research"` and
  `agent_research: { windowSeconds: 86_400, max: 15 }` with D10's cost comment, and give
  `retryAfterPhrase` an hours branch at 120 minutes and over. Write a scratchpad harness
  for `retryAfterPhrase` at 30 s, 60 s, 3,599 s, 7,199 s, 7,200 s and 86,000 s. Verify it
  prints the case count and that every case passes, that every value under 7,200 s
  returns exactly what it returned before the change, and that a run against the
  unchanged original fails the hours cases.
- [x] 2.2 Export `skillKey` from `agent/matcher.ts` without changing its body. Verify the
  diff touches only the `export` keyword, then run `npx tsc --noEmit`.
- [x] 2.3 Add `CompanyDossier` and `ResearchActionResult` to `types/index.ts`, and narrow
  `Job.company_research` to `CompanyDossier | null` (D9). Add `parseCompanyDossier` to
  `lib/parse-job.ts` and use it in `parseJobRow`. Write a harness covering: a valid
  dossier; one with a missing field; a list holding a number; `postedByRecruiter` as a
  string; `null`; an empty object; and extra unknown keys (kept out of the result). Verify
  the case count, all pass, and a red run against a parser that returns its input
  unchanged fails. Then run `npx tsc --noEmit` and `npm run lint`.

## 3. The gateway bridge and browser module

- [x] 3.1 Create `lib/stagehand.ts` (D1, D2): an exported `createGenerateBridge(aiClient)`,
  and `openBrowser(aiClient, { apiTimeoutSeconds })` returning `{ stagehand, page, close }`,
  where `close()` never throws. Verify with `npx tsc --noEmit` and `npm run lint`.
- [x] 3.2 Write a harness for `createGenerateBridge` with a stubbed AI client (no network):
  - a `json_schema` request becomes one forced tool with that schema;
  - a tool reply comes back as `structuredContent`;
  - a text request returns text;
  - a 429 is retried once and then succeeds;
  - a second 429 throws;
  - a reply with no tool call throws;
  - unparseable arguments throw;
  - a request carrying `tools` throws;
  - usage is mapped from camelCase.

  Verify the case count, all pass, and a red run with the retry removed fails the 429
  case.
- [x] 3.3 Live bridge check without Browserbase: a scratchpad script that runs
  `Stagehand.create({ browser: localBrowser.launch(...), model: { generate:
  createGenerateBridge(client) } })` against tetrate.io and extracts D6's homepage schema.
  Verify it returns a non-empty `oneLiner` and `isStaffingOrRecruitingFirm: false`, and
  that the gateway logs show the calls.

## 4. The research run

- [x] 4.1 In `agent/research.ts`, write the pure helpers from D5–D7:
  - cleaning a name to a slug and to name tokens;
  - the aggregator filter;
  - the parked and for-sale test;
  - the ownership decision;
  - link classification and picking;
  - the emptiness test;
  - the `techStack` filter.

  Verify with `npx tsc --noEmit`.
- [x] 4.2 Write a harness for those helpers, using planning's cases:
  - the 24 company names' slugs (`Bill.com` → `billcom`, `Jenner & Block` →
    `jennerandblock`, `Judge Group, Inc.` → `judge`);
  - `billcom.com`'s for-sale page is rejected even though its title contains "billcom";
  - Allen Control Systems is accepted through its host label despite the title "ACS";
  - a `linkedin.com` result is discarded;
  - `"null"`, `"  "` and `"N/A"` are empty;
  - Stripe's links pick `/about` before a blog and a product page, and never `/careers`;
  - Tetrate's stack keeps the Envoy items and drops React and TypeScript, which appear
    in neither the research nor the excerpt.

  Verify the case count, all pass, and red runs (a filter that keeps everything, and an
  ownership check that accepts everything) fail.
- [x] 4.3 Write `researchCompany(input)` (D4–D7): the deadline constants and per-step
  budgets, the session with `api_timeout: 120` closed in `finally`, site lookup, homepage,
  staffing short-circuit, sub-pages, synthesis with one guarded retry, the code-set
  fields, and the outcome log (D11). It accepts injected `openBrowser` / `search` / AI
  client so a harness can stub them. Verify with `npx tsc --noEmit` and `npm run lint`.
- [x] 4.4 Write a harness for `researchCompany` with stubbed browser, search and AI:
  - a normal run reads the homepage and up to three pages, and lists exactly those as
    sources;
  - a staffing flag reads only the homepage and sets `postedByRecruiter`;
  - a browser that fails to open still yields a dossier with no sources;
  - a step that would cross the 75 s deadline is not started, with the clock stubbed;
  - a first synthesis failure with more than 20 s left is retried;
  - a synthesis failure with less than 20 s left returns `null`;
  - `close()` runs exactly once in every case, failures included.

  Verify the case count and all pass.
- [x] 4.5 Run the real synthesis (gateway, no browser) on planning's two cases: Tetrate,
  with research gathered in 3.3, and Robert Half, with a staffing flag. Verify for Tetrate
  that the saved `techStack` has no React or TypeScript, and for Robert Half that the
  overview says the employer is undisclosed, the stack and culture are empty, and
  Robert Half is not described as the organisation. Record the times and token counts.

## 5. The route

- [x] 5.1 Create `app/api/agent/research/route.ts` in D8's order, with
  `export const maxDuration = 120`, the error constants, and `capture` mirrored from the
  find route. Verify with `npx tsc --noEmit`, `npm run lint` and `npm run build` (the
  route table lists `ƒ /api/agent/research`).
- [x] 5.2 In the signed-in Browser pane, before the Browserbase key exists, call the route
  with `fetch` and count `ai_usage` rows for `agent_research` before and after each call:
  - a malformed id returns not found;
  - an unknown UUID returns the identical not-found body;
  - a real job id returns "Company research is unavailable".

  Verify the row count is unchanged after all three, and that no `company_researched`
  event appears in PostHog (allow 30 s for ingestion).
- [x] 5.3 Allowance refusal: insert 15 synthetic `agent_research` rows for the dev user,
  noting their ids, temporarily set a placeholder key in the shell environment only, and
  call the route for a real job. Verify the refusal says "in about N hours", that no
  browser session or model call was made (the server log shows no `[agent/research]`
  line), and that the row count is still exactly 15. Then delete exactly those 15 ids and
  verify the count returns to its earlier value.

## 6. The card

- [x] 6.1 Run `/impeccable shape` for the research card's states: idle with button,
  in-flight, dossier (all nine sections), recruiter notice, no-website notice, empty
  section, error and refusal. Use `job-details.png`, `ui-tokens.md`, `ui-rules.md` and
  `ui-registry.md`. Verify a written shape brief exists before any markup is written.
- [x] 6.2 Rewrite `components/job-details/CompanyResearch.tsx` as the client card (D12)
  and pass `jobId` and `job.company_research` from the page. Verify with
  `npx tsc --noEmit` and `npm run lint`, and that `grep -rln "use client"
  components/job-details` lists only `CompanyResearch.tsx`.
- [x] 6.3 Stage dossiers on one job in the dev DB using memory.md's backup-table pattern:
  back up the row and hash it with `to_jsonb`; stage, in turn, a full dossier, a
  recruiter dossier with empty stack and culture, a no-sources dossier, and a dossier
  whose source is `javascript:alert(1)`. Verify in the pane for each:
  - every section renders in order;
  - the recruiter and no-website notices appear;
  - "Not stated" shows for the empty lists;
  - no link is rendered for the unsafe source, and `javascript:` is absent from the page
    HTML;
  - the age reads correctly;
  - at 375 px there is no horizontal body scroll.

  Then restore the row from the backup, verify the hash is identical, and drop the backup
  table.
- [x] 6.4 With no Browserbase key, press Research Company in the pane and press it again
  immediately. Verify the network panel shows exactly one POST, the button is disabled
  with an announced status, and the card then shows "unavailable" in plain words, with a
  staged earlier dossier still visible (stage and restore as in 6.3).
- [x] 6.5 Run `/imprint` for the new card patterns and update `context/ui-registry.md`.
  Verify the registry has entries for every state shaped in 6.1.

## 7. Docs

- [x] 7.1 Apply D13 to `context/library-docs.md`, `context/architecture.md` and
  `context/code-standards.md`. Verify by grepping the three files for `gpt-4o`,
  `OPENAI_API_KEY`, `stagehand.page`, `modelClientOptions`, `logAgentError(`,
  `Replace the existing` and `Do not add \`maxDuration\``: each remaining hit must be
  inside an explicit SUPERSEDED or "does not exist" note.

## 8. Static verification

- [x] 8.1 Run `npm run lint`, `npx tsc --noEmit`, `npm run build` and
  `openspec validate --all --strict`, and show the output of each. Verify all four pass.

## 9. Live verification (human gate: `BROWSERBASE_API_KEY` in `.env.local`)

- [x] 9.1 Confirm only the key's **name** is present (never print it), then restart the
  preview server and ask the developer to sign in. Run one research on the Tetrate job.
  Verify:
  - a dossier with sources on `tetrate.io`;
  - exactly one new `agent_research` row in `ai_usage`;
  - exactly one `company_researched` event carrying `userId`, `jobId` and `company`;
  - the session shown as ended in the Browserbase dashboard;
  - no `StagehandRuntimeIncompatibleError`;
  - whether a project id was needed (update D3 and `code-standards.md` if so).
- [x] 9.2 Measure site lookup on planning's 24 company names with a scratchpad script
  that calls only search and the ownership check (no model calls). Verify the script
  reports each name's outcome and the overall hit rate. Record it against the 13 of 24
  guessed-domain baseline.
- [x] 9.3 Measure the staffing flag on the 24 names' homepages, about 10 of them
  recruiters by name. Verify the counts are recorded, and treat any misjudged recruiter
  as a defect to discuss, not to tune away silently.
- [x] 9.4 Record timings for five full runs (open, lookup, homepage, each sub-page,
  synthesis, total) and calibrate `BROWSE_DEADLINE_MS` and the step budgets if the data
  calls for it. Verify every run finished under 120 s and the constants' comments cite
  the measurements.
- [x] 9.5 Failure paths, each with `ai_usage` and PostHog counted before and after:
  - a job whose company has no site, which gives a no-sources dossier and one event;
  - a recruiter job, which gives a notice and the homepage only;
  - pressing Research Company twice, which gives one run and one row;
  - leaving the page mid-run, which gives a dossier present on return;
  - a synthesis failure forced by temporarily setting a bogus synthesis model id, which
    gives a plain failure message, no event, and the earlier dossier kept. Revert the
    edit afterwards and verify `git diff agent/research.ts` shows no change from it.

  Verify each matches the spec scenario it exercises.

## 10. Review and close

- [x] 10.1 Run `/feature-review` and fix or triage every finding with the developer;
  re-run the affected verification for each fix.
- [x] 10.2 Update `context/progress-tracker.md`: tick Feature 13, set the status to
  Feature 14, and add the decision entry, including the gateway deprecation as an open
  question. Verify by reading the diff.
- [x] 10.3 Run `/opsx-archive`, then `/remember save`, then commit with a one-line message.
  Verify `openspec validate --all --strict` passes after archiving and `git status` is
  clean after the commit.
