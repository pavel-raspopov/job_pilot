## Context

See `proposal.md` (Why) for motivation. The requirements are in
`specs/model-access/spec.md`. This document covers only how they are met.

These facts constrain the approach. Each was established before this design was written:

- **Every model call goes through one seam.** `createAiClient(timeoutMs?)` returns the
  InsForge SDK client, and the five callers use only `.ai.chat.completions.create`. The
  parameters they pass are:
  - `model`, `messages` (text, or text plus one PDF `file` part), `maxTokens`,
    `temperature`;
  - `tools` (always exactly one function), `toolChoice` (`"required"`, or `"auto"` in
    extraction);
  - `fileParser: { enabled: true }` (extraction only).

  What they read back: `choices[0].message.content` and `.tool_calls`; camelCase `usage`
  (`lib/stagehand.ts` `usageOf`); and `error.statusCode === 429`
  (`lib/stagehand.ts` `isRateLimited`).
- **OpenRouter Chat Completions**, from its docs as read on 2026-12-07:
  - parameters are snake_case (`max_tokens`, `tool_choice`);
  - `tool_choice` is documented as `"none" | "auto" | { type: "function", function: { name } }`,
    and `"required"` is not listed;
  - a file part carries a base64 data URL; a plain URL is documented only for the
    Responses API;
  - with no `file-parser` plugin, a model with native file input reads the PDF natively;
  - `usage` is snake_case;
  - errors come as `{ error: { code, message, metadata? } }` with the HTTP status equal to
    `code` (401, 402, 403, 408, 429, 502, 503);
  - a **200 can carry an error**, either as a top-level `error` with no `choices`, or as
    `choices[0].error` with `finish_reason: "error"`;
  - `provider.data_collection: "deny"` routes only to providers that do not collect data.
- **Routes charge before the call.** Extraction and generation call `recordAiCall`, and
  research calls `reserveAiCall`, before the model is reached. The matcher creates its
  client inside a `try` that already turns any failure into "scoring failed", so the
  jobs are saved unscored.
- **Generation never fails on the model** (Feature 08, decision 3). A failed rewrite
  renders the PDF from the stored profile text.
- **The research route already preflights a secret.** `browserbaseEnv()` is read before
  the billed section, and a throw becomes `UNAVAILABLE_ERROR`.

### Files in scope

**Modified:**
- `lib/insforge-ai.ts` → **`lib/ai-client.ts`** (`git mv`, then rewritten as the adapter);
- `lib/env.ts` (`openRouterEnv()`);
- `app/api/resume/extract/route.ts` (preflight, inline PDF, import);
- `app/api/resume/generate/route.ts` (preflight, import);
- `app/api/agent/research/route.ts` (preflight);
- import lines only in `agent/matcher.ts` and `agent/research.ts`;
- `lib/stagehand.ts` (import line and the comments that name the gateway);
- docs: `AGENTS.md`, `context/library-docs.md`, `context/architecture.md`,
  `context/code-standards.md`, and at the end `context/progress-tracker.md` and
  `memory.md`.

**Frozen:**
- the prompts, models, tools, temperatures and token caps in every caller;
- `lib/ai-rate-limit.ts`, `app/api/agent/find/route.ts`, `types/index.ts`, the database
  and all UI.

Changes to frozen files are limited to one-line type or compile fixes, and only if a
named verify command fails.

**Temporary, never committed:** scratchpad harnesses and test PDFs.

## Goals / Non-Goals

**Goals:**
- Every caller works unchanged against OpenRouter.
- Every request is restricted to providers that do not collect data, and no caller can
  forget it.
- A missing key costs the user no allowance.
- Extraction quality is re-measured on the new path rather than assumed.

**Non-Goals:** a general OpenRouter SDK, streaming, or any request field that no caller
uses today.

## Decisions

### D1. A fetch adapter that keeps the SDK's call surface

`lib/ai-client.ts` exports `createAiClient(timeoutMs = AI_TIMEOUT_MS)`. It returns
`{ ai: { chat: { completions: { create } } } }`, so `stagehand.ts`'s
`Parameters<AiClient["ai"]["chat"]["completions"]["create"]>` and `GatewayClient` types
keep working. `create(params)` sends one `fetch` to
`https://openrouter.ai/api/v1/chat/completions`. The request type, `AiChatParams`, lists
only the fields the callers use (Context), so `tsc` flags any caller that passes
something the adapter does not translate.

`createAiClient` stays `async`, although it no longer awaits anything (it read cookies
for the InsForge session). That way no caller's `await` changes.

*Alternatives:*
- *The `openai` package with `baseURL`*, which is what InsForge's docs suggest. It adds a
  dependency and changes every call site to snake_case and the SDK's error classes.
  Rejected: more diff, no capability the callers need.
- *Rewriting each call site to raw OpenRouter.* Rejected for the same reason, and because
  the provider shape would then be spread over five files.

### D2. Request translation

| Caller field | Sent as |
|---|---|
| `model`, `messages`, `temperature`, `tools` | unchanged |
| `maxTokens` | `max_tokens` |
| `toolChoice: "auto"` | `tool_choice: "auto"` |
| `toolChoice: "required"` with exactly one tool | `tool_choice: { type: "function", function: { name } }` |
| `toolChoice: "required"` with several tools | `tool_choice: "required"` (no caller does this) |
| `fileParser: { enabled: true }` | `plugins: [{ id: "file-parser", pdf: { engine: "native" } }]` |
| always | `provider: { data_collection: "deny" }` |

**Named function instead of `"required"`.** Every caller that forces a call sends one
tool, so naming it forces exactly the same thing. It is also the form OpenRouter
documents. D7's live probe also sends a bare `"required"` once and records whether it
works, for the docs only. The adapter does not depend on that result.

**Native PDF engine, set explicitly.** Without a plugin, OpenRouter's fallback for a
model without native input is `mistral-ocr`, which costs money. The docs also contradict
themselves on which default applies. Naming `native` makes the behaviour explicit. Both
models that receive PDFs (`gemini-2.5-flash` and `-lite`) take native file input.

**Routing restriction set in the adapter**, not at each call site, so no future caller
can leave it out (spec: "Every call is restricted").

**Headers:** `Authorization: Bearer <key>`, `Content-Type`, and `X-Title: JobPilot`, so
the developer can tell this app's traffic apart in the OpenRouter activity log. No
`HTTP-Referer`, since there is no public URL.

### D3. Response and error normalisation

- **Success:** the body is returned with `usage` rewritten to
  `{ promptTokens, completionTokens, totalTokens }`, so `usageOf` in `stagehand.ts` works
  unchanged. `choices` passes through untouched, so `message.content` and
  `message.tool_calls` (with `function.arguments` as a JSON string) read as before.
- **Failure:** the adapter throws `AiProviderError extends Error` with `statusCode` and
  `code`. It throws in these cases:
  - **non-2xx:** `statusCode` is the HTTP status;
  - **200 with a top-level `error`, or `choices[0].error`, or `finish_reason === "error"`:**
    `statusCode` is `error.code`, or 502 when that is missing;
  - **200 with no `choices`:** 502;
  - **abort by the deadline:** 408;
  - **network failure:** 503.

  `isRateLimited()` in `stagehand.ts` keeps working unchanged, because it checks
  `statusCode === 429`.
- **What the error says.** The error's `message` is
  `` `openrouter ${statusCode}${code ? ` ${code}` : ""}` `` and nothing else. The
  provider's own message text, the prompt and the answer are never put on the error.
  Callers log the error they catch, so whatever is on it reaches the logs (spec: logs
  record status and code only).

*Alternative:* return `{ data, error }` like the InsForge SDK. Rejected because the
callers already expect a throw. The SDK client threw on HTTP errors too, which is what
the bridge's retry loop catches.

### D4. Extraction sends the PDF inline, and the quality is re-measured

The extract route downloads the resume with `insforge.storage.from("resumes").download(key)`,
the same key and ownership check as today. It encodes the result as
`data:application/pdf;base64,…` and builds that string once for both calls. The
`createSignedUrl` call and `SIGNED_URL_TTL_SECONDS` are removed from this route. A
download failure is the existing `SERVICE_ERROR`, and it happens before the allowance
check, as signing does now. Uploads are capped at 5 MB, which is about 6.7 MB of JSON
per call; that is acceptable.

**Re-measurement gate:** the 8/8 benchmark was taken through the gateway's parser, and
the native engine may read differently. These must pass before the task is ticked:
- the probe answers `EMPTY_DOCUMENT` on a text-free PDF 3 of 3 times, and quotes the
  first words of the real CV 3 of 3 times;
- extraction scores 8 of 8 on the checks in `library-docs.md` (surname, city, LinkedIn,
  employer, degree, institution, skill count, phone digits).

If native reading is worse, the fallback is to measure `engine: "cloudflare-ai"`, which
is free and text-based, and use it if it passes. The choice and the numbers are recorded
in this design and in `library-docs.md`.

**Result (2026-12-07): native, passing, after D8.** The probe was 3 of 3 on both PDFs
(`gemini-2.5-flash-lite`, 1.2–2.6 s). Extraction first scored 6 of 8 on every engine
(`native`, `cloudflare-ai`, `mistral-ocr`) and every model tried. The engine was never
the cause, so it stays `native`; D8 has the fixes and the numbers.

### D5. The key is checked before anything is charged

`openRouterEnv()` in `lib/env.ts` is its own lazily validated zod schema with one field,
`OPENROUTER_API_KEY`. It copies `browserbaseEnv()` exactly, for the reason given in that
file's comment: a server-only key must never join the boot-time schema that the browser
bundle evaluates. `createAiClient()` calls it, so a missing key makes `createAiClient`
throw before any network call. Each caller then handles that throw:

| Caller | Before this change | After |
|---|---|---|
| research route | `browserbaseEnv()` preflight before billing | also `openRouterEnv()` in the same `try`, so `UNAVAILABLE_ERROR` with no charge |
| extract route | charged, then `createAiClient()` | `openRouterEnv()` preflight before `checkAiRateLimit`, so `SERVICE_ERROR` with no charge |
| generate route | charged, then `rewriteProse()` (never throws) | preflight before `checkAiRateLimit`. When the key is missing: skip the check, the charge and the rewrite, and render from stored text (Feature 08's fallback). Log once. |
| matcher | `createAiClient()` throws inside the existing `try`, so all jobs unscored | unchanged |

The preflight's log line names the missing variable, never its value.

### D6. Timeouts stay as they are

`AI_TIMEOUT_MS = 120_000` and the `timeoutMs` override keep their meaning. The adapter
passes `AbortSignal.timeout(timeoutMs)` to `fetch`. Every route's `maxDuration` is
untouched, and the `code-standards.md` rule linking `maxDuration` to `AI_TIMEOUT_MS`
keeps its meaning, with the path updated.

### D7. Verification

1. **Offline harness** (scratchpad, `jiti`, stubbed `globalThis.fetch`). It checks:
   - the D2 table, field by field, including that `data_collection: "deny"` is present
     on every request;
   - usage normalisation;
   - each D3 failure path, with `statusCode`;
   - that the deadline aborts within 100 ms of `timeoutMs`;
   - that a dummy key never appears in a thrown error's message or in captured console
     output;
   - that `openRouterEnv()` throws with no key and caches once one is set.
2. **Live probes** (scratchpad, the real key, no route, no allowance). For each model
   the code uses (`gemini-3.5-flash-lite`, `gemini-2.5-flash-lite`; see D8), send one plain call and
   one forced tool call. Record latency, `usage`, and that `tool_calls[0]` is present.
   Send one bare `"required"` to record what OpenRouter does with it. Run the D4
   PDF gate.
3. **Click-through** in the signed-in Browser pane, with `ai_usage` and `jobs` counts
   read before and after:
   - a job search that scores new listings;
   - re-upload and extract a CV;
   - generate a resume and confirm its prose is rewritten;
   - research one company.

   Each must succeed and add exactly its allowance row.
4. **Missing-key run.** Restart the dev server with the key absent (a temporary
   `.claude/launch.json` entry that clears it). Extraction and research must refuse with
   +0 `ai_usage`, generation must return a plain PDF with +0, and search must save jobs
   unscored. Then remove the entry.
5. `npm run lint`, `npx tsc --noEmit`, `npm run build` and `openspec validate --all --strict`
   must all pass.

### D8. The retired model is replaced, and extraction is fixed to match (added in apply)

The first live probe returned 404 for `google/gemini-2.5-flash`: OpenRouter has retired it.
It was the model for extraction, generation and research synthesis. The developer chose
`google/gemini-3.5-flash-lite`, which costs the same per token ($0.30 / $2.50 per M),
supports files and tools, and answered in about 1–2.5 s. `gemini-2.5-flash-lite` is
still served and stays where it was (probe, matcher, browsing).

Two ground-truth checks then failed on every engine. Each had a cause the model could
not fix:

| Check | Cause | Fix | After |
|---|---|---|---|
| LinkedIn | Both CVs in `assets/` show only the word "LinkedIn"; the URL lives in a PDF link annotation, which a model reading the page never sees | `lib/pdf-links.ts` reads `/URI` entries from the raw bytes and from Flate streams (PDF 1.5 object streams) with a bounded linear scanner. A field is set only when exactly one distinct LinkedIn `/in/` or GitHub user URL is linked. LinkedIn fills an empty `linkedin_url`, or replaces the model's value only when both name the same profile; GitHub only fills an empty `portfolio_url`. Applied after the empty-profile check, so links alone never make a PDF readable, and inside a `try`, so a malformed PDF costs the links, never a paid extraction | found on both CVs |
| 40+ skills | The CV lists about 60 skills in grouped sections. The prompt never asked for all of them, and this model summarised them to 16–27 | one prompt line: list every skill, tool, language, framework, platform and methodology, one per entry, without summarising | 59–72 |

With both fixes, extraction scored **8 of 8 twice** (native, about 2.4 s, 1,560 prompt
and 784–937 completion tokens). Listing every skill raised the output, so
`EXTRACTION_MAX_TOKENS` goes from 1536 to 2048, about 2× headroom, bounding the worst
case at about half a cent. An extraction with the probe costs about $0.003.

The link parser has its own offline harness (33 cases): both CVs, a link-free PDF, hex
and UTF-16 strings, escapes, nested parentheses, a compressed object stream, ambiguous and
lookalike URLs, decompression bombs, and the review's attacks at the 5 MB upload cap.

**Review fixes (2026-12-07).** `/feature-review` found that the first parser, a regex over
the whole input, took time quadratic in unclosed `/URI(` entries (200 KB: 11 s; a
583-byte stream inflating to them: 27 s) on the request's event loop; that an odd-length
UTF-16 string threw after the extraction was paid for; that failed inflations were not
counted, so 100k tiny streams took 3.4 s; and that overriding the model's LinkedIn could
save a referee's profile. Now every loop is capped (8 MB inflated, 1,000 streams, 500
`/URI` entries, 2,048 characters per string; real CVs have 11–15 streams and 4–6 entries),
the dangling byte is dropped, and the override rule is as above. The same 200 KB input
takes 3 ms, and the worst 5 MB case 49 ms. Live re-run: LinkedIn and GitHub filled,
`resume_extract` +1.

**Generation gets a reasoning model.** The first live generation wrote the current role
in the past tense, the failure Feature 08 picked 2.5-flash to avoid. Measured on the live
profile (one current role, one past) with the route's prompt, tool and input builder:

| Model | Result | Time | Cost |
|---|---|---|---|
| `gemini-3.7-flash` | both roles right, 5/5 | ~7 s | ~$0.005 |
| `gemini-3.8-flash` | both roles right, 2/2 | ~12 s | ~$0.007 |
| `gemini-3.5-flash-lite` | one tense for every role; which one varies between runs | ~1.4 s | ~$0.001 |
| `gemini-3.1-flash-lite` | base form for every role | ~1.7 s | — |
| `gemini-2.5-flash-lite`, `gpt-4.1-mini` | past tense for every role | 1–6 s | — |

Four prompt rewordings, a per-role `tense` field in the input, and one-role calls were all
tried on 3.5-flash-lite. The best passed 1 of 5, and moving the same sentence within the
prompt changed the result, so no prompt fix is kept. The reasoning models obey the
original prompt unchanged. `GENERATION_MODEL` is `google/gemini-3.7-flash`, and
`GENERATION_MAX_TOKENS` rises from 1024 to 3072 because its thinking tokens count against
the cap (1,076–1,363 used, ~2.2× headroom, worst case about 1.2 cents). A truncated reply
still falls back to stored text. The live click-through then printed "Migrates, Owns…"
for the current role and "Designed, Created…" for the past one.

Research synthesis stays on 3.5-flash-lite. Its live run produced a grounded dossier on
the first attempt (task 5.1).

*Observed:* the model returns the name in capitals in some runs, as the CV prints it.
The surname is spelt correctly in every run, and the user sees the name in the form
before saving.

## Risks / Trade-offs

- **[Forced tool calls may behave differently on the new path]**, for example flash-lite's
  intermittent empty `record_matches`. → The matcher's retry, `minItems` and drop logging
  are unchanged and still apply. The live search in D7 checks that scores arrive, and any
  drop counts are logged.
- **[No provider meets `data_collection: "deny"`]** for a model, which shows as a 503. →
  It surfaces in the D7 probes before any click-through. The developer's account privacy
  settings are the first place to check (proposal, Human gates). Loosening the restriction
  is the developer's decision, never a silent fallback.
- **[OpenRouter 429 bursts]**, as before: the gateway's 429s were OpenRouter's. → The
  bridge's backoff is unchanged, and the adapter keeps 429 recognisable.
- **[Native PDF reading changes extraction quality.]** → The D4 gate, with
  `cloudflare-ai` as the measured fallback.
- **[Cost moves to the developer's card]**, and a runaway loop would bill real money. →
  The allowances are unchanged and still cap every route. Setting a credit limit on the
  key in the OpenRouter dashboard is recommended to the developer.
- **[The rest of the backend still sits on InsForge]**, which is winding down. → Out of
  scope (proposal, Non-goals). This change removes the AI dependency, which is the part
  that already failed.

## Migration Plan

There is no data migration. To deploy, set `OPENROUTER_API_KEY` in the host's
environment. Nothing is deployed today. There is nothing to roll back to, since the
gateway path is already dead. A `git revert` restores the old code, but not a working
gateway.
