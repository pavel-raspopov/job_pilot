## Why

Every AI feature is down. On 2026-12-07 the original InsForge project was paused, and
InsForge refused to restore it: `RESTORE_DISABLED: InsForge is winding down`. The data
was moved to a new project, `job-pilot-2`, but its AI gateway rejects every call with
`AI_INVALID_API_KEY`, and names the cloud-managed OpenRouter credential. Nobody on this
project can fix that credential. So job scoring, resume extraction, resume generation
and company research all fail at the first model call.

InsForge's own docs now say to call OpenRouter directly from server code with an
`OPENROUTER_API_KEY`. `context/library-docs.md` already noted that the gateway routes
were "deprecated compatibility wrappers" and that the move would come one day. That day
is now, and the developer has chosen to use their own OpenRouter key.

## What Changes

- **Model calls go straight to OpenRouter** (`POST https://openrouter.ai/api/v1/chat/completions`),
  authorised by a new server-only `OPENROUTER_API_KEY`. Nothing goes through InsForge's
  gateway any more. Tools and temperatures stay as they are, and so do the models,
  prompts and token caps, with one exception below.
- **`gemini-2.5-flash` is replaced** (developer decision, 2026-12-07). OpenRouter retired
  it: every call returns 404. It was the model for extraction, generation and research
  synthesis. Extraction and research move to `gemini-3.5-flash-lite`, which costs the same
  per token ($0.30 / $2.50 per M). Generation moves to `gemini-3.7-flash` (about $0.005
  per resume, output cap 1024 → 3072), because no non-reasoning model kept the current
  role in the present tense (design D8). The extraction gate (design D4, D8) then needed two changes to
  reach 8/8 again: a prompt line asking for every skill, and LinkedIn and GitHub links read
  from the PDF's link annotations (`lib/pdf-links.ts`). The extraction output cap rises
  from 1536 to 2048 tokens.
- **`createAiClient()` keeps its shape.** It still returns an object with
  `.ai.chat.completions.create(params)` that takes the same camelCase parameters
  (`maxTokens`, `toolChoice`, `fileParser`). It still returns an OpenAI-style completion
  with camelCase `usage`, and still throws an error whose `statusCode` is the HTTP
  status. The matcher, research synthesis, the Stagehand bridge and the generate route
  therefore do not change. The adapter uses `fetch`, so no package is added.
- **The client module is renamed** from `lib/insforge-ai.ts` to `lib/ai-client.ts`. Its
  five importers change their import line only.
- **Resume extraction sends the PDF inline.** OpenRouter's Chat Completions docs show a
  file part only as a base64 data URL. A plain URL is documented only for their
  Responses API. So the extract route reads the stored resume and sends
  `data:application/pdf;base64,…`, and no longer signs a URL for the model. The
  generate route's signed URLs are download links for the user, and they stay.
- **Personal data goes only to providers that do not collect it.** Every request sends
  `provider: { data_collection: "deny" }` (developer decision). If no eligible provider
  is available, the call fails, and that is reported as the feature's existing service
  error.
- **A missing or rejected key fails only the AI features.** `OPENROUTER_API_KEY` is read
  through its own lazily validated schema in `lib/env.ts`, the same pattern as
  `browserbaseEnv()`. Pages, sign-in and saved jobs keep working without it. Each AI
  route turns the failure into its existing service error, as it already does today.
- **No `ai_usage` or allowance changes** (developer decision). The cost per action is
  the same as before; only who pays it has changed.

### Source reconciliation

| Conflict | Resolution |
|---|---|
| `AGENTS.md` ("Boilerplate claims that are wrong here"), `context/library-docs.md` (InsForge AI Gateway section, Stagehand bridge), `context/code-standards.md` ("AI models — via `insforge.ai…`", PDF via `fileParser`) and `context/architecture.md` all say there is no OpenRouter key and every call goes through the gateway | **Superseded by this change, as the developer decided on 2026-12-07.** Each document is rewritten to say that calls go direct to OpenRouter with a server-only key. The old gateway section moves under a "SUPERSEDED" heading, which is the pattern `library-docs.md` already uses for GPT-4o and pdf-parse. |
| Feature 13 rejected a free Google AI Studio key because its terms forbid personal data, and EEA apps must use paid services | **Kept.** OpenRouter bills paid credit, and `data_collection: "deny"` keeps requests away from providers that store or train on prompts. |
| The extraction benchmark (`gemini-2.5-flash` 8/8) was measured through the gateway's `fileParser`, whose PDF engine is unknown | **Re-measured, not assumed.** With no plugin, OpenRouter reads the PDF natively on models that support it. The apply phase re-runs the probe and the 8-field check on a real CV before calling extraction done (design D4). |

`build-plan.md` and `project-overview.md` name the provider only in passing
(build-plan § Feature 07: "the InsForge AI gateway"). That is a historical note, not a
requirement, so it is left alone.

## Capabilities

### New Capabilities

- `model-access`: how the server reaches the model provider. Calls are made server-side
  only, with a credential the browser never sees. They go only to providers that do not
  collect prompt data. A missing or failing provider becomes the feature's own service
  error, and never a crash or an outage of the non-AI pages.

### Modified Capabilities

None. The behaviour of scoring, extraction, generation and research is unchanged, and
their specs do not name a provider.

## Impact

**Modified:**
- `lib/insforge-ai.ts` → `lib/ai-client.ts` (the OpenRouter adapter);
- `lib/env.ts` (`openRouterEnv()`);
- `app/api/resume/extract/route.ts` (inline PDF, import, model, one prompt line, output
  cap, profile links);
- `lib/pdf-links.ts` (new: profile links from PDF link annotations);
- the model constant in `app/api/resume/generate/route.ts` and `agent/research.ts`;
- import lines in `agent/matcher.ts`, `agent/research.ts`, `lib/stagehand.ts` and
  `app/api/resume/generate/route.ts`;
- comments in `lib/stagehand.ts` that name the gateway.

**Unchanged:** every other prompt and model, tools, rate limits, `ai_usage`, the database
and the UI.

**Docs:**
- `AGENTS.md` (the boilerplate table row, and the timeout gotcha naming
  `lib/insforge-ai.ts`);
- `context/library-docs.md`, `context/architecture.md`, `context/code-standards.md`;
- `context/progress-tracker.md` and `memory.md` at the end.

**Dependencies:** none added.

### Human gates

- **`OPENROUTER_API_KEY`:** the developer creates it at openrouter.ai → Settings → Keys
  and adds it to `.env.local` themselves. It never passes through chat. Only the name's
  presence is checked; the value is never printed. Without it, nothing past the static
  checks can be verified end to end.
- **Privacy settings on the OpenRouter account** may further restrict providers, and they
  combine with the per-request `data_collection: "deny"`. The developer checks
  openrouter.ai → Settings → Privacy if a live call returns 503 "no provider".
- **Live checks need a signed-in Browser pane**, and signing in is the developer's job.
  The resume PDFs were lost with the old project, so extraction needs a CV re-uploaded on
  `/profile` first.

## Non-goals

- **Moving off InsForge** for auth, the database or storage. That is a separate decision.
- **Adopting the `openai` package**, or streaming, embeddings or images.
- **Changing models, prompts or allowances**, or the `ai_usage` accounting, beyond the
  forced replacement of the retired model.
- **A model fallback** (for example flash on flash-lite 429s). It remains an open follow-up.
- **Restoring the lost resume files.**
- **A test framework.** Verification is `npm run lint`, `npx tsc --noEmit`,
  `npm run build`, `openspec validate --all --strict`, an offline harness for the
  adapter, and a live click-through of each AI feature.
