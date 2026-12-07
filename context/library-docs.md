# Library Docs

Project-specific usage patterns for every third party library in this project. This file only covers how we use each library in this specific project — rules, patterns, and constraints specific to JobPilot.

Read the relevant section before implementing any feature that touches these libraries.

---

## Before Using Any Library

Before implementing any feature that uses a third party library:

1. **Check AGENTS.md** at the project root — it lists every skill installed for this project and how to use them. Skills contain up-to-date API documentation, usage patterns, and best practices specific to this codebase.

2. **Check if an MCP server is configured** for that library. Some tools have MCP servers that give the AI agent direct access to documentation, logs, and debugging tools. If an MCP server is available — use it before falling back to general knowledge.

3. **Read this file** for project-specific patterns that override general library knowledge.

The order of authority is:

```
MCP server (real-time docs) → Skills via AGENTS.md → This file (project rules) → General training knowledge
```

Never rely on general training knowledge alone for library APIs — they change frequently and training data may be outdated.

---

## InsForge

**Check first:** Check AGENTS.md for an installed InsForge skill. If an InsForge MCP server is configured — use it. The skill/MCP will have the latest API patterns.

### Client vs Server

Two separate instances — never mix them:

```typescript
// lib/insforge-client.ts — browser context only
import { createBrowserClient } from "@insforge/sdk/ssr";

export const insforge = createBrowserClient(
  process.env.NEXT_PUBLIC_INSFORGE_URL!,
  process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY!,
);
```

```typescript
// lib/insforge-server.ts — server context only
import { createServerClient } from "@insforge/sdk/ssr";
import { cookies } from "next/headers";

export const createInsforgeServer = async () => {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_INSFORGE_URL!,
    process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        },
      },
    },
  );
};
```

**Rules:**

- Browser client — Client Components, browser-side auth state, realtime subscriptions
- Server client — Server Components, API routes, Server Actions, agent functions
- Never use browser client in server context
- Never use server client in browser context

---

### Auth

```typescript
// Get current user in server context
const insforge = await createInsforgeServer();
const {
  data: { user },
  error,
} = await insforge.auth.getUser();
if (!user) redirect("/login");
```

---

### DB Queries

Queries go through `insforge.database.from(...)` — not `insforge.from(...)`, which
does not exist on the client. Every shipped route and page uses the `database` form.

```typescript
// Read
const { data, error } = await insforge.database
  .from("jobs")
  .select("*")
  .eq("user_id", user.id)
  .order("found_at", { ascending: false });

// Insert — the SDK takes an ARRAY, even for one row
const { data, error } = await insforge.database
  .from("jobs")
  .insert([{ user_id: user.id, title, company, match_score }])
  .select()
  .single();

// Update
const { error } = await insforge.database
  .from("jobs")
  .update({ company_research: dossier })
  .eq("id", jobId)
  .eq("user_id", user.id); // always scope to user
```

**Rules:**

- Always scope queries to `user_id` — never query without user filter
- Always handle the `error` return — never assume success
- Use `.single()` when expecting exactly one row

#### Filtered, counted, paginated reads

The pattern `app/(app)/find-jobs/page.tsx` uses (Feature 11). Every behaviour below
was verified against the live backend on 2026-09-24, not inferred from the library.

```typescript
const from = (page - 1) * PAGE_SIZE;

let query = insforge.database
  .from("jobs")
  .select("*", { count: "exact" })   // total arrives with the rows
  .eq("user_id", userId);

// ONE .or() for everything that needs OR — nested groups under an and(...)
query = query.or(
  `and(or(company.ilike."%${p}%",title.ilike."%${p}%"),or(match_score.lt.70,match_score.is.null))`,
);

const { data, error, count } = await query
  .order("match_score", { ascending: false, nullsFirst: false })
  .order("found_at", { ascending: false })
  .order("id", { ascending: false })  // unique last key: paging needs a TOTAL order
  .range(from, from + PAGE_SIZE - 1);
```

- **`count: "exact"`** sends `Prefer: count=exact`; the number is parsed from the
  `content-range` **response header**, not the body. It survives the InsForge proxy.
- **`postgrest-js` reads `count` only from a successful response.** An offset past the
  last row is answered with **416, `error.code === "PGRST103"`** ("Requested range not
  satisfiable") and `count: null` — so the total is unknown exactly when you need it to
  clamp. Offset 0 is always satisfiable, even over zero rows; ask page 1 for the total.
  An offset landing *exactly* on the total is **not** a 416: it returns 200, empty, with
  the count.
- **Never call `.or()` twice.** PostgREST itself would AND two `or=` parameters, but the
  InsForge records endpoint does not forward a repeated key intact, and the request fails
  with PGRST100 ("failed to parse filter"). Nest the groups inside one `.or()` instead.
- **`.or()` is passed through verbatim** — sanitise it yourself. Two escape layers, in
  this order: SQL `LIKE` (`\` before each of `\ % _`), then PostgREST's double-quoted
  value syntax (`\` before each of `" \`, which doubles the first layer's backslashes).
  Quoting is what protects `, . : ( )` in user text. See `containsPattern()` in
  `page.tsx`.
- **`*` cannot be escaped in a like/ilike pattern** — PostgREST rewrites every `*` to `%`
  before Postgres sees it, so it acts as a wildcard.
- **`nullsFirst: false` is required for a descending sort that should put nulls last**:
  Postgres defaults `DESC` to `NULLS FIRST`. Likewise `.lt()` drops nulls; add
  `col.is.null` to the group if they belong in that band.
- **Repeated `.order()` calls accumulate** into one comma-joined `order=` parameter —
  one multi-key ordering, not three overrides.

---

### Storage

```typescript
const { data, error } = await insforge.storage
  .from("resumes")
  .upload(`${userId}/resume.pdf`, file);

if (error || !data) {
  // handle error
}

// Persist BOTH — url is for display, key is required for download/delete
await insforge.database
  .from("profiles")
  .update({
    resume_pdf_url: data.url,
    resume_pdf_key: data.key,
  })
  .eq("id", userId);
```

**Storage paths:**

- Base resume object key: `{user_id}/resume.pdf` in the `resumes` bucket
- Enforce `{user_id}/` as the first path segment on the server; reject a returned key that does not match

**Rules:**

- Do not pass `upsert: true` — the SDK replaces an existing key in place (standard PUT)
- Always persist the returned `url` and `key` on the profile row
- Never write files to disk — upload the `File` / `Blob` directly
- Path isolation is server-mediated (private bucket; prefix check on the returned key)

---

## Adzuna API

**Check first:** Check AGENTS.md for an installed Adzuna skill. If none exists — use this file and the official Adzuna API docs.

### Job Search

```typescript
// lib/adzuna.ts
export async function searchJobs(
  jobTitle: string,
  location: string,
  country: string = "us",
): Promise<AdzunaJob[]> {
  const params = new URLSearchParams({
    app_id: process.env.ADZUNA_APP_ID!,
    app_key: process.env.ADZUNA_APP_KEY!,
    what: jobTitle,
    category: "it-jobs", // always filter to IT jobs
    results_per_page: "10",
    "content-type": "application/json",
  });

  // Only add where if location is provided
  if (location) {
    params.set("where", location);
  }

  const response = await fetch(
    `https://api.adzuna.com/v1/api/jobs/${country}/search/1?${params}`,
  );

  if (!response.ok) {
    throw new Error(`Adzuna API error: ${response.status}`);
  }

  const data = await response.json();
  return data.results || [];
}
```

### Response Shape

Each Adzuna job result contains:

```typescript
type AdzunaJob = {
  id: string; // stable listing id — the dedup key, stored as jobs.external_id
  title: string;
  company: { display_name: string };
  location: { display_name: string };
  description: string; // snippet only — not full description
  redirect_url: string; // Adzuna tracking URL → redirects to actual job. Its QUERY
  //   (se, utm_*) changes on every request; its PATH is /land/ad/<id> or /details/<id>
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted: "0" | "1"; // "1" means salary is estimated
  contract_type?: string;
  created: string; // ISO date string
  category: { tag: string; label: string };
};
```

### Saving Jobs to DB

```typescript
// Map Adzuna result to jobs table — app/api/agent/find/route.ts holds the shipped
// mapping (salary via formatSalary(), job_type null, found_at left to the default)
const jobRecord = {
  user_id: userId,
  run_id: runId,
  source: "search", // always 'search' for Adzuna jobs
  source_url: null,
  external_id: job.id, // dedup key — never redirect_url (see Deduplication below)
  external_apply_url: job.redirect_url,
  title: job.title,
  company: job.company.display_name,
  location: job.location.display_name,
  salary: job.salary_min
    ? `$${Math.round(job.salary_min / 1000)}k - $${Math.round(job.salary_max! / 1000)}k`
    : null,
  job_type: null, // Adzuna supplies no employment type — never default one
  about_role: job.description, // Adzuna returns snippet — used as description
  match_score: scoredJob.matchScore,
  match_reason: scoredJob.matchReason,
  matched_skills: scoredJob.matchedSkills,
  missing_skills: scoredJob.missingSkills,
  // found_at omitted: the column defaults to now()
};
```

**The skill lists are filtered against `profiles.skills` before they are saved.**
`scoreJobs` runs every result through `restrictToProfileSkills` (`agent/matcher.ts`),
which keeps only profile skills in `matchedSkills` and drops profile skills from
`missingSkills`. Two skills count as the same when they are equal after normalising
case, spacing and punctuation, with `+` and `#` kept. The prompt already asks the
model to draw matched skills from the candidate's own list, and it still put job
titles, industries and skills the candidate lacks there on 10 of 45 jobs. Prompt
wording does not stop invention (see the forced-tool-call rule under OpenRouter). Never write the model's lists to `jobs` without going through `scoreJobs`.

### Deduplication — one row per listing per user

`jobs` has `UNIQUE (user_id, external_id)` and
`CHECK (source <> 'search' or external_id is not null)` (migration `005`). The route:

1. looks up which returned ids the user already has
   (`.select("external_id").eq("user_id", …).in("external_id", ids)`);
2. scores only the rest — a saved job is never re-scored (it is billed, and the model
   gives the same listing different scores from run to run) — **except a saved row
   with no score**, which joins the same scoring call and is filled in with
   `.update({…4 scoring columns}).eq("external_id", id).is("match_score", null)`. The
   `is null` guard makes it fill-only: a concurrent fill turns it into a no-op;
3. inserts with conflict-ignore and counts only what comes back:

```typescript
const { data, error } = await insforge.database
  .from("jobs")
  .upsert(rows, { onConflict: "user_id,external_id", ignoreDuplicates: true })
  .select("match_score"); // ONLY the rows actually inserted
```

- **Probed on InsForge (2026-10-22):** `upsert` is absent from the SDK docs but works —
  the SDK wraps `postgrest-js`. A duplicate is skipped with no error and is missing from
  `data`; the existing row is not overwritten. NULL keys never conflict.
- **The unique index must not be partial.** `on_conflict` emits `ON CONFLICT (cols)`
  with no predicate, which Postgres cannot match to a partial index.
- **A plain `insert([...])` is atomic** — with the constraint in place, one known row
  rejects the whole batch with 23505. Never go back to it for search results.
- The lookup alone is not enough (two tabs race); the constraint alone is not enough
  (known jobs would still be scored). Both are needed.

**Rules:**

- Always include `category=it-jobs` — never search Adzuna without this filter
- Never pass `where` if location is empty — omit the parameter entirely
- `source` is always `'search'` for Adzuna jobs — never any other value
- `salary_is_predicted: "1"` means Adzuna estimated the salary — this is normal
- Adzuna description is a snippet — the model scores from it, not a full description
- Default country to `'us'` — support `gb`, `au`, `ca` as alternatives
- **Retry a 503, and nothing else.** Under a burst on the shared key, Adzuna answers
  503 in about 0.7 s, and the same query succeeds a moment later. `searchJobs()` makes
  at most 3 requests, waiting 300–600 ms and then 600–1200 ms (jittered), all under the
  one 10 s `AbortSignal`. It skips a retry when less than 2.5 s would remain.
- **Never retry a 429.** It is the free tier's per-minute quota, shared by every user:
  a retry within seconds cannot succeed and spends more of it. Adzuna sends no
  `Retry-After` on either status

---

## Browserbase + Stagehand (company research)

**Pinned at exactly `@browserbasehq/stagehand@4.2.0`.** v4 is a different API from the v3 snippets this section used to carry: `Stagehand.create(...)` instead of `new Stagehand(...)`, `extract(instruction, schema, options)`, and every `Page` method is an async RPC. There is no separate `@browserbasehq/sdk` import; Stagehand bundles it. The code lives in `lib/stagehand.ts` (session + model bridge, nothing about research) and `agent/research.ts` (the run). There is no `lib/browserbase.ts`.

### Opening a session

```typescript
import { Stagehand, browserbase } from "@browserbasehq/stagehand";

const browser = await browserbase.launch({ apiKey, api_timeout: 120 });
const stagehand = await Stagehand.create({ browser, model: { generate } });
const [page] = await browser.context.pages();
// … then, always in `finally`:
await stagehand.close();
await browser.close();
```

- **`api_timeout` is the session's own expiry** (seconds, SDK minimum 60). The Browserbase SDK names it `api_timeout`, not `timeout`. If the serverless function is killed mid-run, `finally` never runs and this ends the session.
- **No project id is read.** `projectId` is optional in 4.2.0's session params; `browserbaseEnv()` in `lib/env.ts` holds only `BROWSERBASE_API_KEY` (its own lazily-validated schema, so a missing key cannot break job search). Verified live: the key alone is enough.
- **Every launch uploads `dist/assets/stagehand-extension.zip`** (450 KB) with `createReadStream`. Nothing imports it, so `next.config.ts` traces it explicitly, and `serverExternalPackages` keeps Stagehand out of the bundle (Turbopack cannot bundle its `new URL("../", import.meta.url)`).
- **The route needs `maxDuration`.** The old note here said Browserbase "runs independently" and that no `maxDuration` was needed. That is wrong for this design: every browser-side model call runs in our process (below), so the route waits for the whole run.

### Model calls: the `generate` bridge

v4's `model` option takes either a provider name plus an API key, with no `baseURL`, or `{ generate }`: a callback the SDK runs **in our process** for every browser-side model call. `createGenerateBridge()` in `lib/stagehand.ts` answers it with `createAiClient()` from `lib/ai-client.ts`, so browsing uses the same OpenRouter key, `data_collection: "deny"` and error handling as every other call. Until 2026-12 it called the InsForge AI gateway; the bridge itself did not change.

- A `json_schema` request (what `extract()` sends) becomes one forced tool call whose `parameters` are the request's schema. No `response_format` is sent, as in `agent/matcher.ts`. The schema's `$schema` key is accepted.
- A plain request becomes a plain call; a request carrying `tools` (`act()`, agents) is refused.
- One retry after 2.5 s on a 429. `AiProviderError.statusCode` carries the status, so `isRateLimited()` still recognises it. The 429s come in bursts (3 of 6 back-to-back runs hit one through the gateway; one retry recovered every one seen). The first live run through OpenRouter (2026-12-07) made 6 bridge calls with no 429 and no failure.
- **Each `extract()` makes two calls:** the extraction, then Stagehand's own "Metadata" progress check.
- Browsing model: `google/gemini-2.5-flash-lite`, `maxTokens: 2048`.

### Page API (v4)

- `page.goto(url, { timeout, waitUntil: "load" })` resolves to a `Response` (`status()`) or null. **Use `"load"`, not `"domcontentloaded"`:** roberthalf.com renders client-side, with 20 characters of body text at DOMContentLoaded and 2,306 at load. The earlier event made its homepage read as empty. Not `"networkidle"`, which analytics can hold open.
- `page.url()` and `page.title()` return promises.
- `page.evaluate(fn)` runs in the page: use it for the anchors and the ownership evidence.
- `stagehand.extract(instruction, zodSchema, { timeout })` resolves to `{ data, metadata }`.
- **Never ask `extract()` for links.** Typed as `z.string()`, the model returns element ids (`"0-282"`). Typed as `z.url()`, Stagehand resolves ids to URLs but one non-link pick fails the whole extract (3 of 7 runs). `.catch("")` hides the field from that resolution entirely. Read anchors with `evaluate` and choose in code.

### Company Research Pattern

`researchCompany()` in `agent/research.ts`. It never throws; `null` means no dossier could be written. The route (`app/api/agent/research/route.ts`) owns auth, ownership, the profile gate, the allowance and saving.

1. **Find the site.** Browserbase Search ("{company} official website", aggregators discarded), then the guessed `https://www.{slug}.com`. Each candidate is loaded and **accepted only if the page names the company**: the host label equals the slug, or the slug is in the host, title or `og:site_name`, or every word of a multi-word name appears as a whole word. Parked and for-sale pages are rejected (a `ww<n>.` host, parking hosts, for-sale text). Measured: `www.billcom.com` is a parked page whose title contains "billcom". **The Adzuna redirect is not used**: 0 of 14 left `adzuna.com`.
2. **Homepage** `extract`: `oneLiner`, `productSummary`, `signals`, `isStaffingOrRecruitingFirm`. `"null"`, `"n/a"`, `"none"` and whitespace count as empty (Robert Half returned the string `"null"`). An empty homepage means thin research.
3. **Staffing firm:** stop browsing. The homepage is still a source, but its research is **not sent to synthesis**. Given it, the model described the recruiter as the employer.
4. **Up to three sub-pages**, chosen in code from same-site anchors: about › engineering › blog › product. Careers, pricing, legal and login pages are never read.
5. **Deadline:** browsing stops 75 s after the request started; each step starts only if its minimum fits. Synthesis must end by 115 s, with one retry only if ≥ 20 s remain. `maxDuration = 120`.
6. **Synthesis:** `google/gemini-2.5-flash`, temperature 0.4, `maxTokens: 2048`, one forced tool `record_dossier` with the eight written fields, validated with zod.
7. **Code, not prompt**, for every rule the prompt was measured to break:
   - `techStack` keeps only entries whose `skillKey` occurs in the research or the posting (flash copied the matched skills on 2 of 2 runs);
   - for a staffing firm, `culture` passes the same filter against the posting, and the overview is made to say the employer is undisclosed;
   - `sources`, `postedByRecruiter` and `researchedAt` are set by code.

| Field             | Type     | Set by                      |
| ----------------- | -------- | --------------------------- |
| companyOverview   | string   | model (recruiter: guarded)  |
| techStack         | string[] | model, grounding-filtered   |
| culture           | string[] | model (recruiter: filtered) |
| whyThisRole       | string   | model                       |
| yourEdge          | string[] | model                       |
| gapsToAddress     | string[] | model                       |
| smartQuestions    | string[] | model                       |
| interviewPrep     | string[] | model                       |
| sources           | string[] | code — pages actually read  |
| postedByRecruiter | boolean  | code — homepage reading     |
| researchedAt      | string   | code — ISO time             |

**Measured (local Chrome, 2026-10-23):** a full run (homepage + 3 pages) took about 26 s, 8 browsing calls, synthesis 6–7 s and 1,100–1,350 output tokens. That is about $0.006–0.009 per run, so the `agent_research` allowance is 15 per rolling 24 h. Not yet measured over Browserbase.

**Known limitation:** free-text `yourEdge` items sometimes claim the candidate's stack "aligns with the technologies {company} uses" when the research names no such thing (3 of 4 Tetrate runs). Prose cannot be filtered by the code check.

---

## OpenRouter (model access)

Every model call goes **straight to OpenRouter** (`POST https://openrouter.ai/api/v1/chat/completions`) from server code, through one adapter: `createAiClient()` in `lib/ai-client.ts`. The key is the server-only `OPENROUTER_API_KEY` in `.env.local`, read by `openRouterEnv()` in `lib/env.ts` (lazily validated, like `browserbaseEnv()`, so the browser bundle never evaluates it). There is no `openai` package and no SDK: the adapter is `fetch`. This replaced the InsForge AI gateway on 2026-12-07, when InsForge paused the old project and the new project's gateway rejected every call (`AI_INVALID_API_KEY` on InsForge's own managed credential). The developer pays OpenRouter directly; the key has a credit limit.

### The adapter keeps the old call surface

`createAiClient(timeoutMs = AI_TIMEOUT_MS)` returns `{ ai: { chat: { completions: { create } } } }`, the shape the InsForge SDK had, so callers did not change beyond the import. `create()` takes camelCase params and translates them:

| Caller passes | OpenRouter receives |
| --- | --- |
| `model`, `messages`, `temperature`, `tools` | the same |
| `maxTokens` | `max_tokens` |
| `toolChoice: "auto"` | `tool_choice: "auto"` |
| `toolChoice: "required"` with one tool | `tool_choice: { type: "function", function: { name } }` (documented; a bare `"required"` also worked live, but nothing depends on it) |
| `fileParser: { enabled: true }` | `plugins: [{ id: "file-parser", pdf: { engine: "native" } }]` |
| *(always)* | `provider: { data_collection: "deny" }`, header `X-Title: JobPilot` |

`data_collection: "deny"` keeps CVs and profiles away from providers that store or train on prompts (developer decision). If no eligible provider serves a model, the call fails with a 503-style error; loosening it is the developer's call, never a silent fallback. Account-level privacy settings at openrouter.ai → Settings → Privacy combine with it.

The result is the OpenAI shape: read `choices[0].message.content` and `choices[0].message.tool_calls`, whose `function.arguments` is a **JSON string**. `usage` is camelCased to `{ promptTokens, completionTokens, totalTokens }`.

### Errors

Every failure throws `AiProviderError` with `statusCode` and, when OpenRouter gives one, `code`. Its message is only `openrouter <status> <code>`: never the key, the prompt or the provider's text, so it is safe to log.

| What happened | `statusCode` |
| --- | --- |
| HTTP error | that status (401 bad key, 402 out of credit, 429 rate limited, …) |
| a 200 whose body has `error`, `choices[0].error` or `finish_reason: "error"` | the error's code, else 502 |
| a 200 with no choices, or a body that is not JSON | 502 |
| network failure | 503 |
| deadline (`AbortSignal.timeout(timeoutMs)`, covers headers and body) | 408 |

Callers catch it in their existing `try` and turn it into their own service error. A missing key throws from `createAiClient()` before any request; the routes check `openRouterEnv()` *before* `checkAiRateLimit` so a misconfigured server never charges an allowance (extraction and research refuse, generation renders from stored text, search saves jobs unscored).

### Timeouts

`AI_TIMEOUT_MS = 120_000` is the default for a single call. Routes pass a smaller, deadline-derived `timeoutMs` so all their work fits inside `maxDuration` (`context/code-standards.md` → Routes that call a model).

### PDF input

OpenRouter's Chat Completions API takes a PDF only as a **base64 data URL** (a plain URL is documented for its Responses API only). The extract route downloads the resume with `storage.from("resumes").download(key)`, builds `data:application/pdf;base64,…` once, and sends it to both calls:

```ts
messages: [{ role: "user", content: [
  { type: "text", text: prompt },
  { type: "file", file: { filename: "resume.pdf", file_data: pdfDataUrl } },
] }],
fileParser: { enabled: true },
```

Uploads are capped at 5 MB, so the request stays under about 6.7 MB. Engines: `native` (the model reads the PDF itself, billed as input tokens), `cloudflare-ai` (free text extraction) and `mistral-ocr` (paid OCR). All three scored the same on the real CV, so it stays `native`.

**A model never sees a link's URL.** CVs often print "LinkedIn" or "GitHub" and keep the URL in a PDF link annotation; every engine and model left `linkedin_url` empty. `lib/pdf-links.ts` reads `/URI` entries from the bytes (raw objects and Flate object streams) when exactly one profile URL of each kind is linked. The route uses LinkedIn to fill an empty field, or to replace the model's value only when both name the same profile (a CV may hyperlink a referee), and GitHub only to fill an empty portfolio. The input is an uploaded file parsed synchronously, so every loop is capped (8 MB inflated, 1,000 streams, 500 entries, 2,048 characters per string); the first, regex-based version took 11 s on 200 KB of crafted input.

### Structured output — forced tool calls, and when NOT to force them

There is no JSON mode in use: use `tools` plus `toolChoice`, parse `arguments` inside a `try`/`catch`, then validate with zod. `enum` constraints in the tool's JSON schema are honored.

**Never force a tool call on input the model may not be able to read**, and gate extraction on a tool-free probe. Both rules were measured through the gateway and re-measured through OpenRouter: the probe on `gemini-2.5-flash-lite` answered `EMPTY_DOCUMENT` 3 of 3 on a blank PDF and quoted the CV 3 of 3. The full reasoning is under the superseded gateway section below.

### Models (measured 2026-12-07)

`google/gemini-2.5-flash`, the model for extraction, generation and research synthesis, is **retired on OpenRouter** (404). Prices are per million tokens in / out.

| Use | Model | Price | Measured |
| --- | --- | --- | --- |
| Extraction | `google/gemini-3.5-flash-lite` | $0.30 / $2.50 | 8/8 twice on the ground-truth checks, ~2.4 s, ~$0.003 with the probe. Needs the "every skill" prompt line (16–27 of ~60 skills without it) and `lib/pdf-links.ts` for LinkedIn |
| Extraction probe, matcher, browsing | `google/gemini-2.5-flash-lite` | $0.10 / $0.40 | unchanged; probe 3/3 + 3/3, matcher scored 8 of 8 in one call |
| Generation | `google/gemini-3.7-flash` | $0.75 / $3.75 | the only tier that keeps the current role in the present tense: 5/5, ~7 s, ~$0.005. Non-reasoning models (3.5- and 3.1-flash-lite, 2.5-flash-lite, gpt-4.1-mini) write one tense for every role, and no prompt wording fixed that. It reasons first, so its cap is 3072 tokens |
| Research synthesis | `google/gemini-3.5-flash-lite` | $0.30 / $2.50 | grounded dossier on the first attempt, ~2 s |

Reasoning models spend output tokens before answering, and those count against `max_tokens`: `gemini-3.8-flash` at the old 1024 cap returned `finish_reason: "length"` with no tool call. Size the cap from a measured run.

### Spend

`GET https://openrouter.ai/api/v1/key` with the key returns `usage`, `limit` and `limit_remaining`. It lags a few seconds behind calls, so read it before and after a batch rather than per call.

---

## InsForge AI Gateway (SUPERSEDED 2026-12-07 — use the OpenRouter section above)

Kept for its measurements and history. Nothing in the code calls the gateway any more, and the model table below is the 2026-08 benchmark through it.

**This project does not call OpenAI, Anthropic, or Google directly.** All model access goes through the InsForge AI gateway, already available on the installed `@insforge/sdk` as `client.ai`. There is no `OPENAI_API_KEY` and no `openai` package. Usage is billed to InsForge credits — the free plan includes $1/month, refreshed monthly, which is roughly 1,250 resume extractions.

Verified on this project (2026-08-28): 531 models, 133 of them file-capable, brokered via OpenRouter. Model ids are `provider/model`, e.g. `google/gemini-2.5-flash`, `openai/gpt-4o`, `anthropic/claude-sonnet-5`. List them with `GET /api/ai/models` (admin key required — the anon key is rejected on that endpoint, though it is accepted for chat completions).

### Basic call

```ts
const insforge = await createInsforgeServer();
const completion = await insforge.ai.chat.completions.create({
  model: "google/gemini-2.5-flash",
  messages: [{ role: "user", content: "…" }],
  maxTokens: 64,
});
const text = completion.choices[0].message.content;
```

### Response shape — two different shapes, do not mix them up

| Layer | Shape |
| --- | --- |
| Raw HTTP `POST /api/ai/chat/completion` | `{ text, tool_calls, metadata: { usage } }` |
| SDK `client.ai.chat.completions.create` | OpenAI-normalized: `{ id, object, created, model, choices, usage }` |

Through the SDK, read `choices[0].message.content` and `choices[0].message.tool_calls`. Reading the raw `text` / `tool_calls` fields off the SDK result returns `undefined`.

### The 30-second timeout

The SDK's HTTP client defaults to `timeout: 30000`. A real multi-page PDF exceeds that — the gateway has to fetch the file, parse it, and run the model. Pass a longer `timeout` (or `0` to disable) when constructing a client for AI work; keep the default for session reads. See `app/api/resume/extract/route.ts`.

### PDF and image input

Send the file as a content part alongside the text prompt, and enable the parser:

```ts
messages: [{ role: "user", content: [
  { type: "text", text: prompt },
  { type: "file", file: { filename: "resume.pdf", file_data: signedUrl } },
] }],
fileParser: { enabled: true },
```

`file_data` accepts either a URL or a `data:application/pdf;base64,…` URI. Both work. Prefer a **short-lived signed URL** from `storage.from(bucket).createSignedUrl(key, seconds)` — base64 inflates a 5MB PDF to ~6.7MB of JSON. Never return that signed URL to the browser.

### Structured output — forced tool calls, and when NOT to force them

`ChatCompletionRequest` has **no `response_format`**, so JSON mode is unavailable. Use `tools` plus `toolChoice`. `arguments` arrives as a **JSON string** — parse it inside a `try`/`catch`, then validate with zod. `enum` constraints in the tool's JSON schema are honored.

**Hard-won rule: never force a tool call on input the model may not be able to read.** With `toolChoice: "required"` and an empty or unreadable PDF, the model cannot decline — so it invents plausible content. Measured on a text-free PDF: it returned a complete fabricated profile ("John Doe", San Francisco, generic skills), and did so whether `toolChoice` was `"required"` or `"auto"`, with or without a prompt rule forbidding invention and a `document_contains_resume` flag in the schema. Prompt wording does not fix this.

What does work: **gate on a separate probe call that has no tool attached.** Asked plainly to copy the first words of the document or reply `EMPTY_DOCUMENT`, the model answered correctly 10/10 (5/5 blank, 5/5 real CV, byte-identical replies). With no schema to fill, there is nothing to invent into. Run the probe first, and only extract when it reports readable text.

### Model choice and cost

Two constants in `app/api/resume/extract/route.ts`: `EXTRACTION_MODEL` and `PROBE_MODEL`. Benchmarked against a real CV on 8 ground-truth checks — surname, city, LinkedIn URL, employer, degree, institution, skill count, phone digits:

| Model | in / out per M | Checks | Cost per extraction |
| --- | --- | --- | --- |
| `google/gemini-2.5-flash` | $0.30 / $2.50 | **8/8** | $0.00164 |
| `openai/gpt-4.1-mini` | $0.40 / $1.60 | 7/8 | $0.00145 |
| `openai/gpt-4o-mini` | $0.15 / $0.60 | 5/8 | $0.00046 |
| `google/gemini-2.5-flash-lite` | $0.10 / $0.40 | fails identity | $0.00030 |
| `openai/gpt-5-nano` | $0.05 / $0.40 | never calls the tool | — |

**Do not downgrade the extraction model to save money.** The cheap tiers fail on identity fields: `flash-lite` misspelled the surname and returned the wrong city, and `gpt-4o-mini` silently dropped LinkedIn, degree, and institution. Those are precisely the errors a user saves without noticing.

The saving lives in the probe, which only decides whether the document has text — it runs on `flash-lite` at `maxTokens: 24`, cutting that call from ~$0.00041 to ~$0.00009.

Total is roughly **$0.0017 per extraction**, about 580 on the free plan's $1/month credit. The PDF is paid for twice in prompt tokens, once per call; that duplication is the deliberate price of the no-fabrication guarantee above.

### Other supported options

`webSearch: { enabled, maxResults }` (citations land in `message.annotations`), `thinking: true` on Anthropic models, `stream: true` for an async iterable, plus `temperature`, `topP`, `maxTokens`, and `parallelToolCalls`. `client.ai.embeddings.create` and `client.ai.images` also exist.

### Deprecation note

InsForge's own architecture docs describe the backend AI proxy routes as "deprecated compatibility wrappers" and suggest reading `OPENROUTER_API_KEY` from the dashboard and calling the provider directly server-side. The gateway works today and needs no key, so this project uses it. If it is ever withdrawn, the migration is confined to the model constant and the call site.

---

## OpenAI GPT-4o (SUPERSEDED — use the OpenRouter section above)

**Check first:** Check AGENTS.md for an installed OpenAI skill. The skill will have the latest API patterns and model capabilities.

### Structured JSON Response

```typescript
import OpenAI from "openai";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

const response = await openai.chat.completions.create({
  model: "gpt-4o",
  response_format: { type: "json_object" },
  temperature: 0.3,
  messages: [
    {
      role: "system",
      content: "You are a job matching assistant. Return only valid JSON.",
    },
    {
      role: "user",
      content: `Your prompt here`,
    },
  ],
});

const result = JSON.parse(response.choices[0].message.content!);
```

**Temperature settings:**

- `0.3` — matching, scoring, extraction, research synthesis — deterministic results
- `0.7` — resume generation — natural variation

**Max tokens:**

- Job matching + scoring: `300`
- Company research synthesis: `800`
- Resume generation: `1000`
- Profile extraction from resume: `800`

**Rules:**

- Model string is always `'gpt-4o'` — never use other model names
- Always use `response_format: { type: 'json_object' }` for structured data
- Always parse `response.choices[0].message.content` as string — even with json_object it returns a string
- Always validate parsed JSON before using — wrap in try/catch
- Match threshold is always `MATCH_THRESHOLD` from `lib/utils.ts` — never hardcode 70
- Company research synthesis must always return a complete dossier — never return empty even if browser research failed

---

## PostHog

**Check first:** Check AGENTS.md for an installed PostHog skill. If a PostHog MCP server is configured — use it. The skill/MCP will have the latest client and server patterns.

### Client Setup (Browser) — Next.js 15.3+

PostHog is initialised in `instrumentation-client.ts` at the project root (the Next.js 15.3+ pattern — runs once on the client before hydration). No provider component and no manual init call are needed.

```typescript
// instrumentation-client.ts
import posthog from "posthog-js";

const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;

if (token) {
  posthog.init(token, {
    api_host: "/ingest", // reverse-proxied in next.config.ts
    ui_host: "https://eu.posthog.com",
    defaults: "2026-01-30", // autocapture + automatic pageviews ON
    capture_exceptions: true,
    debug: process.env.NODE_ENV === "development",
  });
}
```

**Reverse proxy:** `next.config.ts` routes `/ingest/*`, `/ingest/static/*`, and `/ingest/array/*` to the PostHog EU hosts so ad blockers do not drop events. Keep all three rewrites.

### Identify / Reset

Identification is client-side only.

```typescript
// components/PostHogIdentify.tsx — rendered in app/(app)/layout.tsx for authed users
posthog.identify(userId, { email });

// components/layout/LogoutButton.tsx — reset before the sign-out server action runs
posthog.reset();
```

### Server Setup

```typescript
// lib/posthog-server.ts — used later by server-side product events (job_found, company_researched)
import { PostHog } from "posthog-node";

export function getPostHogClient(): PostHog | null {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  if (!token) return null;
  return new PostHog(token, {
    host: process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.i.posthog.com",
    flushAt: 1, // send immediately
    flushInterval: 0, // no batching — Next.js functions are short-lived
  });
}
```

**Rules:**

- Client init lives in `instrumentation-client.ts` — never re-init PostHog elsewhere
- Keep autocapture + automatic pageviews ON (`defaults`) — do not set `capture_pageview: false`
- Identify only on the client (`PostHogIdentify`); reset on logout (`LogoutButton`) — never identify server-side
- Server client: always `await posthog.flush()` after capture in a shared client — events are lost without it
- `flushAt: 1` and `flushInterval: 0` always set on server client
- Event names must match exactly the list in `code-standards.md` — no bespoke auth events
- Always include `userId` as a property on every server-side event

---

## @react-pdf/renderer

**Check first:** Check AGENTS.md for an installed react-pdf skill. PDF generation APIs can differ from general training knowledge.

Installed: `@react-pdf/renderer@4.9.0`. Peer range covers React 19. **No `serverExternalPackages` entry is needed** — the package is already in Next.js's default externals list (`node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/serverExternalPackages.md`).

### Resume PDF Generation

Working reference: `app/api/resume/generate/`.

```tsx
// resume-document.tsx — JSX lives here, not in route.ts.
// Next.js documents route handlers as route.ts / route.js only, so keep the
// JSX in a colocated .tsx and export a render function the route calls.
import path from 'node:path'
import { Document, Font, Page, Text, View, StyleSheet, renderToBuffer } from '@react-pdf/renderer'

const FONT_DIR = path.join(process.cwd(), 'app/api/resume/generate/fonts')

Font.register({
  family: 'Inter',
  fonts: [
    { src: path.join(FONT_DIR, 'Inter-Regular.ttf'), fontWeight: 400 },
    { src: path.join(FONT_DIR, 'Inter-SemiBold.ttf'), fontWeight: 600 },
  ],
})
Font.registerHyphenationCallback((word) => [word]) // default breaks words mid-glyph

const styles = StyleSheet.create({
  page: { padding: 40, fontFamily: 'Inter', fontSize: 10 },
  heading: { fontFamily: 'Inter', fontWeight: 600, fontSize: 14 },
})

// Simplified. The real one (resume-document.tsx) also takes the model's prose
// and a `stopByMs` deadline: it re-renders at tighter densities until the
// resume fits one page, and keeps its last render if the deadline arrives.
export function renderResumePdf(profile: Profile): Promise<Buffer> {
  return renderToBuffer(<ResumeDocument profile={profile} />)
}
```

```typescript
// route.ts
const buffer = await renderResumePdf(profile)

// upload() takes File | Blob — NOT a Node Buffer, which is what
// renderToBuffer returns. The Uint8Array copy is required, not ceremony: a
// Buffer may be backed by a SharedArrayBuffer, so it is not assignable to
// BlobPart under strict TypeScript.
const file = new File([new Uint8Array(buffer)], 'generated-resume.pdf', {
  type: 'application/pdf',
})

// Uploading to an existing key REPLACES it (standard PUT semantics per the
// SDK's own doc comment) — there is no upsert flag to pass.
const { data } = await insforge.storage
  .from('resumes')
  .upload(`${userId}/generated-resume.pdf`, file)

// The resumes bucket is PRIVATE. data.url is a record, not a fetchable link —
// hand the browser a short-lived signed URL instead.
const { data: signed } = await insforge.storage
  .from('resumes')
  .createSignedUrl(data.key, 300)
```

### Fonts — do not use the built-in Helvetica

The built-in standard fonts are WinAnsi-only and fail **silently**. Measured on a real render, then confirmed by decoding the PDF's own text operators:

| Input | Helvetica rendered |
| --- | --- |
| `Павел Распопов` | `025;` / ` 0A?>?>2` — mangled into garbage, not blank |
| `•` | dropped entirely — every bullet marker invisible |
| `—` | dropped — `Jan 2021 — Present` becomes `Jan 2021  Present` |
| `·` | fine |
| `José Ferreira-Lühr` | fine — Latin-1 is covered |

The bullet and dash losses affect every document, not just non-Latin ones. Register a Unicode TTF instead. Inter Regular + SemiBold (SIL OFL, the app's own typeface via `next/font`) are bundled at `app/api/resume/generate/fonts/`; after registering, all of the above render correctly **and** pdf.js text extraction returns them character-perfect — which matters because applicant tracking systems parse resumes as text.

`Font.register` takes `src` as a **string** only — a standard font name, a file path, a URL, or a base64 data URL. It does not take a Buffer. Loading by path is preferred over inlining base64 (635KB of TTF becomes ~850KB of base64 in source).

**Fonts loaded by path need a file-tracing entry.** Nothing imports the TTFs, so Next cannot infer them and the serverless bundle ships without them — working in dev and 404-ing only in production:

```typescript
// next.config.ts
outputFileTracingIncludes: {
  '/api/resume/generate': ['./app/api/resume/generate/fonts/**'],
}
```

### Supported CSS properties

### "One page" is not a layout property — measure it

`<Page>` has no overflow guard: content that does not fit simply starts a second
page, and nothing errors. A "single-page PDF" requirement therefore cannot be met
by choosing a bullet cap and hoping — measured on this layout, 3 roles × 6
one-line bullets alongside a 43-skill profile is 2 pages while the same profile
with 2 roles is 1 page, so the fit depends on the profile.

`renderResumePdf` renders, counts pages, and retries at a tighter budget until it
fits (`PAGE_FIT_LADDER`). Two things worth copying if another feature ever emits
a document:

- **Read the page count from the PDF, not from the component.** `@react-pdf`
  exposes no page count and its `onRender` callback is browser-only, so the count
  comes from the page tree's `/Count` in the rendered bytes.
- **Tighten the type before dropping content.** The stylesheet is built by a
  `buildStyles(density)` factory that scales every point measurement, so a
  retry can compress the layout instead of deleting a candidate's achievements.
  Note that a `NaN` measurement does not throw — `@react-pdf/stylesheet` logs a
  parse error and renders the document without that property, so a missing
  density silently changes the layout. TypeScript is the guard: keep such fields
  required.

Local re-renders are cheap and repeat no model call, so a fit loop costs CPU
only. Verify a layout change by rendering the worst realistic profile and
counting pages — a fixture that happens to fit proves nothing about one that
does not.

### Style property support

The earlier claim in this doc — that only 14 properties work and "others are silently ignored" — is **wrong**, verified against `node_modules/@react-pdf/stylesheet/lib/index.d.ts`. `borderBottomWidth`, `borderBottomColor`, `marginBottom`, `letterSpacing`, `textTransform`, and `flexWrap` are all typed and all render. Check the stylesheet package's types rather than trusting a fixed list; TypeScript rejects an unsupported property at build time.

Colors must be literal values (`'#101828'`) — a PDF has no CSS variables. Copy the values from `app/globals.css` `@theme` so the document matches the app. This is the one place in the codebase where a hex literal is correct.

**Rules:**

- Server-side only — never import in a client component
- Always `renderToBuffer` — not `renderToStream` or `PDFDownloadLink`
- PDF generation only in `app/api/resume/` routes
- Buffer uploaded straight to InsForge Storage — never written to disk
- Save the storage url and key to the profile row after upload
- Every AI route that renders a PDF still needs `export const maxDuration`

---

## recharts (dashboard charts)

**Check first:** no recharts skill is installed (checked 2026-12-07). Read the typings in `node_modules/recharts/types/` — v3 differs from v2 training knowledge.

Installed: `recharts@3.11.1` and `react-is@19.2.4`, both **exact pins**. 3.11.1 was the newest release at least two weeks old when added (Feature 14). **`react-is` is a recharts peer and must match the installed React version** — bump it in the same commit as `react`/`react-dom`. The `react-is@16` under `prop-types` is a separate nested copy; leave it.

Working reference: `components/dashboard/AnalyticsCharts.tsx`.

- **Client only.** Charts measure the DOM and use hooks, so the file is `"use client"`. Keep every chart in that one file so recharts stays out of other routes' bundles; pass plain `{ label, value }[]` props across the server/client boundary.
- **Colours are theme variables**, passed as strings: `fill="var(--color-info)"`, `stroke="var(--color-accent)"`, gradient `stopColor="var(--color-accent)"`. SVG presentation attributes accept `var()`. A misspelt variable renders **black**, not an error — check computed `fill` in the browser.
- **Sizing:** a fixed-height wrapper (`h-64`) holding `<ResponsiveContainer width="100%" height="100%" initialDimension={{ width: …, height: … }}>`. Without `initialDimension` the server render has no size and recharts logs a zero-size warning.
- **Accessibility:** set `accessibilityLayer={false}` on the chart, put `aria-hidden="true"` on its wrapper, and follow it with an `sr-only` `<table>` (caption = chart title, one row per point). Screen readers then get the data once, as text.
- **Empty data:** render an empty-state message instead of the chart when every value is zero or the array is empty — never empty axes.

---

## pdf-parse (SUPERSEDED — send the PDF to the model instead; see OpenRouter above)

**Check first:** Check AGENTS.md for an installed pdf-parse skill.

### Extract Text from Uploaded Resume

```typescript
import pdf from "pdf-parse";

// In API route handling resume upload
export async function POST(req: NextRequest) {
  const formData = await req.formData();
  const file = formData.get("resume") as File;
  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const pdfData = await pdf(buffer);
  const extractedText = pdfData.text; // raw text content

  // Send to GPT-4o for structured extraction
}
```

**Rules:**

- Server-side only — never import in client components
- `pdfData.text` is raw unformatted text — GPT-4o handles the structure extraction
- Always handle parse errors — some PDFs are image-based and return empty text
- If `pdfData.text` is empty or very short — return error to user: "Could not extract text from this PDF. Please try a different file."
