## 0. Human gate

- [x] 0.1 *(Done 2026-12-07: the developer added the key; `grep -c` printed `1`.)* **The developer** creates an OpenRouter key (openrouter.ai → Settings → Keys),
  recommended with a credit limit. They add `OPENROUTER_API_KEY=…` to `.env.local`
  themselves; it never goes through chat. Verify that the name is present without
  printing it (`grep -c '^OPENROUTER_API_KEY=.' .env.local` prints `1`). If a probe later
  returns 503 "no provider", the developer checks openrouter.ai → Settings → Privacy.

## 1. Credential and adapter

- [x] 1.1 In `lib/env.ts`, add `openRouterEnv()`: a lazily validated one-field schema for
  `OPENROUTER_API_KEY` with a cache. Copy `browserbaseEnv()` and its comment explaining
  why it is separate (design D5). Verify with `npx tsc --noEmit` and `npm run lint`.
- [x] 1.2 Run `git mv lib/insforge-ai.ts lib/ai-client.ts`, then rewrite it as the
  OpenRouter adapter:
  - `createAiClient(timeoutMs = AI_TIMEOUT_MS)` keeps its `.ai.chat.completions.create`
    shape;
  - `AiChatParams` lists only the fields the callers use;
  - request translation as in D2, including the named-function form of `"required"`, the
    native `file-parser` plugin and `provider: { data_collection: "deny" }`;
  - response and error normalisation as in D3: `AiProviderError` with `statusCode` and
    `code`, a message that holds only the status and code, and camelCase `usage`;
  - `AbortSignal.timeout(timeoutMs)` (D6);
  - the header comment rewritten for OpenRouter, keeping the `maxDuration` rule.

  Verify with `npx tsc --noEmit` and `npm run lint`. Both will fail on the five stale
  imports until 1.3.
- [x] 1.3 Change the import line to `@/lib/ai-client` in `agent/matcher.ts`,
  `agent/research.ts`, `lib/stagehand.ts`, `app/api/resume/extract/route.ts` and
  `app/api/resume/generate/route.ts`. Update the `stagehand.ts` comments that say "InsForge
  gateway" or "InsForge credit", and the AI_TIMEOUT_MS path in the extract and generate
  comments. Change no code beyond that. Verify with `npx tsc --noEmit` and `npm run lint`,
  both clean, and `git diff --stat` touching only these files plus 1.1 and 1.2.

## 2. Offline harness

- [x] 2.1 *(Done: 31 of 31 cases passed.)* Write a scratchpad harness (`jiti` with the `@` alias, stubbed
  `globalThis.fetch`, a dummy key) covering D7 step 1:
  - each row of the D2 table, field by field, and `data_collection: "deny"` on every
    request;
  - usage normalisation;
  - a thrown `AiProviderError` with the right `statusCode` for: 401, 402, 429, 503,
    a 200 with a top-level `error`, a 200 with `choices[0].error`, a 200 with no
    `choices`, a network error (503), and a deadline abort (408, within 100 ms of
    `timeoutMs`);
  - `isRateLimited()` from `lib/stagehand.ts` returning true for the 429 error;
  - the dummy key appearing in no error message and no captured console line;
  - `openRouterEnv()` throwing with the key unset.

  Verify that the harness prints its case count and that every case passed.

## 3. Callers

- [x] 3.1 In `app/api/resume/extract/route.ts`:
  - add the `openRouterEnv()` preflight before `checkAiRateLimit`; a throw logs the
    variable name and returns `SERVICE_ERROR` (D5);
  - replace `createSignedUrl` with `storage.from("resumes").download(resumeKey)`, build
    the `data:application/pdf;base64,…` string once, and pass it as `file_data` to both
    calls (D4);
  - remove `SIGNED_URL_TTL_SECONDS` and the comments that mention signing for the model.

  Verify with `npx tsc --noEmit` and `npm run lint`, and read the diff to confirm the
  prompts, models, tool and `toolChoice: "auto"` are unchanged.
- [x] 3.2 In `app/api/resume/generate/route.ts`, add the preflight before
  `checkAiRateLimit`. When the key is missing: skip the check, `recordAiCall` and
  `rewriteProse`; render from stored text with an empty prose result; log once (D5).
  The download links (`createSignedUrl`) stay. Verify with `npx tsc --noEmit` and
  `npm run lint`, plus a diff read.
- [x] 3.3 In `app/api/agent/research/route.ts`, read `openRouterEnv()` in the same
  preflight `try` as `browserbaseEnv()`. A throw is `UNAVAILABLE_ERROR` before billing.
  Verify with `npx tsc --noEmit` and `npm run lint`.

## 4. Live verification (human gate 0.1; no route, no allowance)

- [x] 4.1 *(Done 2026-12-07: `gemini-2.5-flash` returned 404, retired; replaced by `gemini-3.5-flash-lite`, design D8. All four adapter calls succeeded: 3.5-flash-lite 1.6 s plain and 1.0 s tool, 2.5-flash-lite 0.3 s and 0.6 s, `usage` normalised, `tool_calls[0]` present. A bare `"required"` returned 200 with one tool call.)* Run a scratchpad probe through `createAiClient()` with the real key, for
  `google/gemini-2.5-flash` and `google/gemini-2.5-flash-lite`: one plain call and one
  forced single-tool call each. Also send one raw bare `tool_choice: "required"`. Record
  latency, normalised `usage`, the presence of `tool_calls[0]`, and what the bare
  `"required"` did. Verify that all four adapter calls succeed. A 503 "no provider"
  stops the run and goes to the developer (design, Risks).
- [x] 4.2 *(Done 2026-12-07: probe 3/3 blank and 3/3 CV; extraction 8/8 twice, native engine, after the two fixes in design D8. Link parser harness 19/19.)* Run the D4 PDF gate through `createAiClient()` with the real CV from `assets/`
  and a generated text-free PDF:
  - the probe gives `EMPTY_DOCUMENT` 3 of 3 times on the blank PDF and quotes the CV's
    first words 3 of 3 times;
  - extraction scores 8 of 8 on the ground-truth checks.

  If either fails, measure `engine: "cloudflare-ai"`, keep whichever passes, and record
  the numbers in `design.md` (D4). Verify by showing the results table.

## 5. Click-through (human gate: the developer signs in to the Browser pane)

- [x] 5.1 *(Done 2026-12-07. Baseline: 55 jobs, all scored; `agent_find` 12,
  `agent_research` 17, `resume_generate` 1. Search: +8 jobs, 8 of 8 scored in one call,
  `agent_find` +1. Research (Bullish): dossier saved from 3 pages, bridge 6 calls with
  0 failures, 1 synthesis attempt, `agent_research` +1. Generation: prose rewritten,
  `resume_generate` +1, but the current role came out in the past tense, which led to
  design D8's switch to 3.7-flash; re-run: tenses right, +1. Extraction (CV uploaded by the
  developer): form filled in 6.9 s, LinkedIn and GitHub from the PDF links, 2 roles with the
  first current, ~60 skill chips, Save not clicked, `resume_extract` +1.)* Read the `ai_usage` rows by route and the `jobs` count for the user (InsForge
  MCP `run-raw-sql`, read-only). Then:
  1. run a job search that finds new listings;
  2. upload the CV on `/profile` and extract it;
  3. generate a resume;
  4. research one job's company.

  Verify that each succeeds, that new jobs carry scores, that the extracted fields
  populate the form (do not click Save Profile), that the generated PDF's prose differs
  from the stored text, that a dossier is saved, and that `ai_usage` rose by exactly one
  row per action. Read `[agent/research] outcome` and the matcher logs with
  `preview_logs` for failures or drops.
- [x] 5.2 *(Done 2026-12-07, dev server started through a wrapper with `OPENROUTER_API_KEY=''`, which Next keeps over `.env.local`: extraction showed its service error, +0; generation returned a PDF from stored text, +0; research showed "Company research is unavailable right now.", +0; search saved 10 of 10 jobs unscored, its own `agent_find` +1 as before; `/profile` and `/find-jobs` loaded. `git diff .claude/launch.json` empty after removal.)* **Missing-key run.** Add a temporary `.claude/launch.json` configuration that
  starts the dev server with `OPENROUTER_API_KEY` cleared. Then:
  - extraction and research must show their unavailable messages with +0 `ai_usage`;
  - generation must return a PDF with +0 `ai_usage`;
  - a search must save jobs unscored;
  - `/find-jobs` and `/profile` must load.

  Remove the configuration and verify that `git diff .claude/launch.json` is empty.

## 6. Docs and close-out

- [x] 6.1 *(Done 2026-12-07. Also reworded generic "gateway call" comments in `lib/ai-rate-limit.ts`, the find and research routes, `agent/matcher.ts`, `agent/research.ts` and `ResumeUpload.tsx`. The grep leaves only historical lines: `build-plan.md`, tracker history, the SUPERSEDED section and "until 2026-12" notes.)* Update `AGENTS.md`:
  - the "Boilerplate claims that are wrong here" row about OpenRouter is now correct
    advice, so move it out of the table into a short note;
  - the timeout gotcha gets the `lib/ai-client.ts` path;
  - the `insforge-ai.ts` mention in the setup row is updated.

  Then update `context/library-docs.md`:
  - a new "OpenRouter" section from the measured 4.1 and 4.2 results, covering the
    adapter's shape, the D2 table, the PDF data URL, `data_collection`, errors and usage;
  - the "InsForge AI Gateway" section moves under a SUPERSEDED heading;
  - the Stagehand bridge paragraph is corrected.

  Also update `context/architecture.md` (the stack row and the file tree entry) and
  `context/code-standards.md` (the "AI models" and "PDF reading" rules, and the
  `AI_TIMEOUT_MS` path). Verify that
  `grep -rn "insforge-ai\|InsForge AI gateway" AGENTS.md context lib app agent`
  returns only lines that are deliberately historical (SUPERSEDED sections and tracker
  history).
- [x] 6.2 *(Done 2026-12-07: lint exit 0, tsc exit 0, build exit 0 with all 12 routes, `openspec validate --all --strict` 6 passed 0 failed.)* Run `npm run lint`, `npx tsc --noEmit`, `npm run build` and
  `openspec validate --all --strict`, and show the output (verification-before-completion).
  All four must pass.
- [x] 6.3 *(Done 2026-12-07: `/feature-review` found 1 Critical, 3 Important and 9 Minor; the Critical and Important were fixed and re-verified, and the Minors are deferred in `memory.md`. Tracker updated and `/remember save` run.)* Run `/feature-review`, fix or record its findings, then update
  `context/progress-tracker.md` and run `/remember save` before the commit.
