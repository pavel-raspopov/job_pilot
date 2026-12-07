# Memory — InsForge move + call-openrouter-directly

Last updated: 2026-12-07

## What was built

**The backend moved.** InsForge paused the original project and refused to restore it
(`RESTORE_DISABLED: InsForge is winding down`). A new project, `job-pilot-2`, was created,
and the developer's dump in `backups/` was restored into it: the schema, every row
(hash-checked) and the `resumes` bucket. The resume PDFs themselves were lost; the
developer re-uploaded the CV. `.env.local`, `.insforge/` and the MCP env point at the new
project. `backups/` is now in `.gitignore`.

**OpenSpec change `call-openrouter-directly`** (not yet archived). The new project's AI
gateway rejected every call (`AI_INVALID_API_KEY` on InsForge's own credential), so all
model calls now go straight to OpenRouter with the developer's key.
- **New:**
  - `lib/ai-client.ts`, renamed from `lib/insforge-ai.ts` with `git mv`. It is a `fetch`
    adapter with the same `createAiClient().ai.chat.completions.create` surface.
  - `lib/pdf-links.ts`: LinkedIn and GitHub URLs from the PDF's link annotations, read
    with a bounded linear scanner.
  - The change folder `openspec/changes/call-openrouter-directly/`. The proposal, the delta
    spec `model-access` and `tasks.md` are complete; `design.md` holds D1–D8 and every
    measurement.
- **Modified:**
  - `lib/env.ts`: `openRouterEnv()`.
  - Import lines in the matcher, research, stagehand, extract and generate.
  - The extract route: inline base64 PDF, preflight, model, the "every skill" prompt
    line, output cap 2048, and links applied after the empty-profile check inside a `try`.
  - The generate route: preflight, `gemini-3.7-flash`, output cap 3072.
  - The research route: preflight.
  - `agent/research.ts`: synthesis model.
  - "gateway call" comment wording in `ai-rate-limit`, the find and research routes, the
    matcher, research and `ResumeUpload.tsx`.
- **Docs:**
  - `AGENTS.md`: the boilerplate table, timeout gotcha and SDK row.
  - `context/library-docs.md`: a new "OpenRouter (model access)" section, the gateway
    section marked SUPERSEDED, and the bridge paragraph.
  - `context/architecture.md` and `context/code-standards.md`.
  - `context/progress-tracker.md`: a new entry at the top of Decisions.

## Decisions made

- **OpenRouter direct, server-only key.** `OPENROUTER_API_KEY` lives in `.env.local`
  only; the developer pasted it and it never passes through chat. The key has a **$5
  credit limit**, and about $0.17 was used by the end of this session.
- **`provider: { data_collection: "deny" }` on every call** (developer decision).
- **The allowances are unchanged** (developer decision). A missing key charges nothing:
  - each route checks `openRouterEnv()` before `checkAiRateLimit`;
  - extraction and research refuse;
  - generation renders the stored text;
  - search still charges its own `agent_find` and saves the jobs unscored.
- **Models**, because `google/gemini-2.5-flash` is retired on OpenRouter (404):
  - Extraction and research synthesis use `gemini-3.5-flash-lite` (developer-approved).
  - Generation uses `gemini-3.7-flash`, chosen during apply and recorded in D8. It was the
    only tier that keeps the current role in the present tense (5/5). The non-reasoning
    models write one tense for every role whatever the prompt says. About $0.005 per
    resume.
  - Probe, matcher and browsing stay on `gemini-2.5-flash-lite`.
- **PDF links:** a link fills an empty LinkedIn field, or replaces the model's value only
  when both are the same profile. GitHub fills only an empty portfolio. Nothing is filled
  when two distinct profiles are linked.

## Problems solved

- **OpenRouter Chat Completions takes a PDF only as a base64 data URL**, so the extract
  route downloads the file; it no longer creates a signed URL for the model.
- **A model never sees a hyperlink's URL.** Every engine (native, cloudflare-ai,
  mistral-ocr) and model left LinkedIn empty, hence `lib/pdf-links.ts`.
- **Without an explicit prompt line, 3.5-flash-lite condenses skills** to 16–27 of ~60.
- **Reasoning models spend `max_tokens` on thinking.** With too low a cap they return
  `finish_reason: "length"` and no tool call. Size caps from a measured run.
- **`/feature-review` found the first link parser was quadratic.** 200 KB took 11 s, and a
  583-byte bomb stream took 27 s. It also threw on odd-length UTF-16, never counted failed
  inflations, and could overwrite LinkedIn with a referee's profile. All four were fixed:
  the worst 5 MB input now takes 49 ms, and a 33-case harness passes.
- **Next keeps an env var that is already set, even an empty one, over `.env.local`.** A
  dev server started with `OPENROUTER_API_KEY=''` therefore behaves as if the key is
  missing.

## Current state

- **Every OpenSpec task is ticked except 6.3**, which still needs this save and the
  commit. 6.3 is ticked once the commit is made.
- Lint, `tsc`, build and `openspec validate --all --strict` (6 specs) all pass.
- **Live through the pane:** search scored 8/8, research produced a dossier, generation
  wrote the right tenses, and extraction filled both links. Each action added exactly one
  `ai_usage` row. Missing-key run: +0 for extraction, research and generation.
- **Nothing is committed.** The developer commits directly on `main`, only when asked;
  `memory.md` is staged with the work. Never commit `backups/` or `.insforge/`.
- **Dev DB:** 73 jobs, 10 of them unscored, left by the missing-key test search; they are
  scored the next time a search finds them. The `resume_extract` and `resume_generate`
  rows are from verification.
- **Deferred Minor review findings:**
  - links: `www.` and non-`www.` forms or different letter case count as two profiles;
    `?trk=` links and `m.linkedin.com` are rejected; a URL ending in an escaped `)` keeps
    it;
  - extract downloads the PDF before the rate-limit check;
  - a string provider error code goes into the error message unchanged;
  - a generation that runs out of tokens logs only "no tool call";
  - type casts without a comment in `lib/ai-client.ts:174-175`;
  - the scope added during apply (prompt lines, `pdf-links`, the 3.7-flash switch), which
    the developer has not yet approved separately.

## Next session starts with

Commit the change on `main`, with a one-line message. Then run `/opsx-archive
call-openrouter-directly`. After that, Feature 14, the Dashboard Page with full UI: read
the Feature 14 section of `context/build-plan.md` and `context/designs/dashboard.png`.

## Open questions

- **Generation with no key has no rate limit**, so renders and uploads are unbounded on a
  misconfigured server.
- **Does 3.7-flash fit three roles in 3072 tokens?** Only a two-role profile was measured
  (1,076–1,363 tokens used).
- **InsForge is winding down.** Auth, the database and storage still depend on it, and
  moving off it is a separate decision.
- **Extracted names in capitals:** 3.5-flash-lite sometimes returns the name in capitals
  when the CV prints it that way.
- **Carried over:**
  - does InsForge rotate refresh tokens (the proxy refreshes on `/api`)?
  - are uploaded Stagehand extensions left behind when a run is killed?
  - the load-failed research card has never rendered;
  - another user's job has not been tested live;
  - `ai_usage` retention is unhandled;
  - only four markets are searched, and only Adzuna's first page.
- **Optional follow-ups:**
  - a model fallback on flash-lite 429s;
  - `reserveAiCall` for the other AI routes;
  - the deferred Minors above.

## Testing notes

- **Sign in first.** Signing in is the developer's job; never automate it. Never click
  Save Profile while testing.
- **OpenRouter spend:** `GET https://openrouter.ai/api/v1/key` returns `usage` and
  `limit_remaining`. It lags a few seconds behind calls.
- **Scratchpad harnesses** (re-create them if the scratchpad was cleared; they use jiti
  with `alias: { "@": "D:/web/job_pilot" }` and `--env-file=.env.local`):
  - an adapter harness with a stubbed `fetch` (31 cases);
  - the link harness (33 cases);
  - the PDF gate, which copies the route with an export line, uses jiti aliases for
    `next/server`, `next/cache` and `zod`, and needs `jsx: true` when the route imports
    `.tsx`;
  - a tense gate on the generate route.
- **Missing-key or env-override runs:** use a temporary `.claude/launch.json` entry, then
  restore it and check that `git diff .claude/launch.json` is empty. Two `next dev`
  servers can't share the folder, so stop the normal one first.
- **Allowance window:** to re-test, back up the rows, shift `created_at` back 25 h, then
  restore and compare hashes.
- **Reading a generated resume PDF:** fetch the Download link in the page and decode the
  Flate streams with `DecompressionStream`. Fonts are CID with ToUnicode maps.
- **Line endings:** `context/`, `AGENTS.md` and most source files are CRLF in the working
  copy (`core.autocrlf`). Edit with node scripts that keep the file's EOL; `sed -i` and
  heredocs break it. `openspec/` and `memory.md` are LF.
- Never print `.env.local` values.
