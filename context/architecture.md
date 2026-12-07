# Architecture

## Stack

| Layer                          | Tool                     | Purpose                                          |
| ------------------------------ | ------------------------ | ------------------------------------------------ |
| Framework                      | Next.js 16 (App Router)  | Full stack framework                             |
| Auth + DB + Storage + Realtime | InsForge                 | Entire backend                                   |
| Cloud browser                  | Browserbase              | Company research — browsing company public pages |
| AI browser control             | Stagehand                | Company page interaction and content extraction  |
| Job Discovery                  | Adzuna API               | Job search and discovery                         |
| AI models                      | OpenRouter (direct)      | Matching, research, extraction, generation       |
| Analytics                      | PostHog                  | Event tracking (charts read `jobs`, Feature 17)  |
| PDF generation                 | @react-pdf/renderer      | Resume PDF rendering                             |
| Styling                        | Tailwind CSS + shadcn/ui | UI components and styling                        |
| Language                       | TypeScript strict        | Throughout                                       |

---

## Folder Structure

```
/
├── AGENTS.md
├── instrumentation-client.ts               → PostHog browser init (Next.js 15.3+ client instrumentation)
├── context/
│   ├── project-overview.md
│   ├── architecture.md
│   ├── ui-tokens.md
│   ├── ui-rules.md
│   ├── ui-registry.md
│   ├── code-standards.md
│   ├── library-docs.md
│   ├── build-plan.md
│   └── progress-tracker.md
├── app/
│   ├── layout.tsx                          → Root layout
│   ├── page.tsx                            → Homepage
│   ├── (auth)/
│   │   ├── login/
│   │   │   └── page.tsx                   → Login page (client, Suspense-wrapped)
│   │   └── callback/
│   │       └── route.ts                   → OAuth code exchange (Route Handler)
│   ├── (app)/
│   │   ├── layout.tsx                     → Authed layout — Navbar + main + Footer
│   │   ├── dashboard/
│   │   │   └── page.tsx                   → Main dashboard
│   │   ├── profile/
│   │   │   └── page.tsx                   → Profile form + resume management
│   │   └── find-jobs/
│   │       ├── page.tsx                   → Find Jobs page — search controls + jobs list
│   │       └── [id]/
│   │           └── page.tsx               → Individual job details page
│   └── api/
│       ├── agent/
│       │   ├── find/route.ts              → Trigger Adzuna job discovery
│       │   └── research/route.ts          → Trigger company research agent
│       ├── resume/
│       │   ├── generate/
│       │   │   ├── route.ts               → Generate resume PDF from saved profile
│       │   │   ├── resume-document.tsx    → PDF layout + renderResumePdf (server-only)
│       │   │   └── fonts/                 → Inter Regular/SemiBold TTFs (see note)
│       │   └── extract/route.ts           → Extract profile data from uploaded resume PDF (OpenRouter, inline PDF + link annotations)
├── agent/
│   ├── adzuna.ts                          → Adzuna API job discovery (search, country, salary, normalisation)
│   ├── research.ts                        → Company research — Browserbase + Stagehand + OpenRouter
│   ├── matcher.ts                         → Batched job scoring against the profile (OpenRouter)
│   ├── extractor.ts                       → Job description extraction + structuring (model call)
│   └── types.ts                           → Agent-specific types (NOT built — see note below)
├── actions/
│   ├── auth.ts                            → signInWithOAuthAction (stores PKCE verifier cookie), signOutAction
│   ├── profile.ts                         → Profile save + update
│   └── jobs.ts                            → Job status updates
├── db/
│   └── migrations/
│       └── 001_initial_schema.sql         → InsForge schema (source of truth, applied via MCP run-raw-sql)
├── components/
│   ├── ui/                                → shadcn/ui components only
│   ├── PostHogIdentify.tsx                → Client-side posthog.identify() for authed users
│   ├── layout/
│   │   ├── Navbar.tsx
│   │   ├── NavbarNav.tsx
│   │   ├── LogoutButton.tsx
│   │   └── Footer.tsx
│   ├── homepage/
│   │   ├── Hero.tsx
│   │   ├── HowItWorks.tsx
│   │   └── Features.tsx
│   ├── dashboard/
│   │   ├── StatsBar.tsx
│   │   ├── RecentActivity.tsx
│   │   └── AnalyticsCharts.tsx
│   ├── profile/
│   │   ├── ProfileForm.tsx
│   │   ├── ResumeUpload.tsx
│   │   ├── ResumePreview.tsx            → PLANNED, still unbuilt (see note below)
│   │   └── CompletionIndicator.tsx
│   ├── find-jobs/
│   │   ├── SearchControls.tsx
│   │   ├── JobsTable.tsx              → CONTAINER: the list URL's only writer (see note below)
│   │   ├── JobFilters.tsx             → presentational; props + callbacks only
│   │   └── JobsPagination.tsx         → presentational; props + callbacks only
│   └── job-details/
│       ├── JobInfo.tsx
│       ├── MatchScore.tsx
│       ├── JobDescription.tsx
│       ├── CompanyResearch.tsx
│       └── JobActions.tsx
├── lib/
│   ├── insforge-client.ts                 → InsForge browser client instance
│   ├── insforge-server.ts                 → InsForge server client (30s timeout; session/DB reads) + cached getSessionUser()
│   ├── auth-flow.ts                       → OAuth PKCE/return-path cookies, safeReturnPath, fixed login error codes
│   ├── ai-client.ts                       → OpenRouter adapter, createAiClient() (120s deadline; AI routes only)
│   ├── pdf-links.ts                       → Profile URLs from a PDF's link annotations (resume extraction)
│   ├── stagehand.ts                       → Browserbase session via Stagehand 4.2.0 + the model `generate` bridge
│   ├── posthog-server.ts                  → PostHog server client (server-side events)
│   ├── env.ts                             → Boot-validated env (+ lazy serverEnv() for server-only vars)
│   ├── ai-rate-limit.ts                   → Per-user limits for billed AI routes
│   ├── profile-completion.ts              → Profile completeness + enum guards
│   ├── parse-profile.ts                   → Untrusted `profiles` row → Profile
│   ├── parse-job.ts                       → Untrusted `jobs` row → Job
│   ├── job-list-params.ts                 → Find Jobs list URL contract: parse + write (see note below)
│   ├── dashboard-jobs.ts                  → Dashboard: the user's paged `jobs` read, shared by stats and charts
│   ├── dashboard-stats.ts                 → Dashboard stat cards: pure computation
│   ├── dashboard-charts.ts                → Dashboard charts: pure per-UTC-day and score-band counts
│   ├── dashboard-activity.ts              → Recent Activity: newest runs + research, pure merge
│   └── utils.ts                           → Shared utility functions
└── types/
    └── index.ts                           → Global TypeScript types
```

**`ResumePreview.tsx` is planned but still unbuilt.** Feature 06 deferred it
because nothing displayed a stored resume yet. Feature 08 was the first feature
that could have justified it and deliberately did not build it: the generated
resume's download link lives in the Resume card's existing footer row, beside
the button that produced it, and `context/designs/profile.png` shows only the
empty-state card, so no design binds the decision. Build it when a feature needs
to *display* a resume rather than link to one.

**`agent/types.ts` is planned but deliberately unbuilt.** Feature 10 was the
first feature that could have created it and chose not to: each of its four
agent types (`AdzunaCountry`, `AdzunaJob`, `AdzunaSearchResult`, `ScoredMatch`)
has exactly one owning module and at most two consumers, so a shared types file
would be a barrel by another name — which `code-standards.md` forbids outside
`components/ui/`. Types are exported from the module that owns them. Build it
when a third module needs a type it does not own. Same reasoning as
`ResumePreview.tsx` above.

**`agent_logs` has no writer, deliberately.** `code-standards.md` once described a
`logAgentError(runId, …)` helper; it does not exist. Feature 10 had one caller
and skipped it. Feature 13 deferred it again for a structural reason:
`agent_logs.run_id` is NOT NULL and references `agent_runs`, which Feature 16
reads as the user's *search* history, so a research run must not create one.
Logging research there would need a migration that belongs to neither
feature. Agents log with `[agent/*]` / `[api/*]` console prefixes instead;
`researchCompany()` logs one outcome record per run, as counts and enums only
(site source, rejections, pages read, deadline skips, 429 retries, tokens).

**`JobsTable.tsx` is the Find Jobs list container, not a bare table.** Since
Feature 11 the list's view — text query, match filter, sort, page — lives in the
URL, and `app/(app)/find-jobs/page.tsx` runs one filtered, ordered, counted,
ranged query for twenty rows. `JobsTable` receives that page of rows plus the
total and range as facts, derives none of them, and is the URL's only writer:
every control changes the list by navigating. It composes `JobFilters` above the
table card and `JobsPagination` inside its footer; both stay presentational. The
four files above are therefore not four peers. The component split survived the
move unchanged, as Feature 09 intended — what changed is where the rows come
from and where the four values are held.

**`lib/job-list-params.ts` is the list's URL contract, and it has two callers.**
`page.tsx` parses `searchParams` with it (`parseJobListParams`, zod with a
fallback per field — a hand-edited URL never throws) and `JobsTable` writes
hrefs with it (`jobListHref`, which emits only non-default values so
`/find-jobs` is the canonical zero state), plus `normalizeQuery` so the client
predicts exactly what the server will parse. That is what clears the
no-single-caller rule that left `agent/types.ts` and `ResumePreview.tsx`
unbuilt: two consumers of one contract, which split across two files would put
the parameter names and defaults in two places free to drift. The query itself
is **not** in it — one caller, so it stays a local `loadJobsPage()` in
`page.tsx`.

**`app/api/resume/generate/fonts/` holds two Inter TTFs** (SIL Open Font
License), registered with `Font.register` at render time. They are not
decoration: `@react-pdf/renderer`'s built-in Helvetica is WinAnsi-only and
silently mangles Cyrillic, drops the `•` bullet marker, and drops the `—` date
separator. `next.config.ts` carries an `outputFileTracingIncludes` entry for
them — nothing imports the files, so without it the serverless bundle ships
without the fonts and fails only in production.

---

## System Boundaries

| Folder        | Owns                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------ |
| `app/`        | Pages and API routes only. No business logic.                                                          |
| `agent/`      | All agent logic. Adzuna discovery, company research, matching, extraction. Nothing here touches React. |
| `actions/`    | Server Actions for UI-triggered mutations only. Profile save, profile update.                          |
| `components/` | UI only. No data fetching logic. No direct DB calls.                                                   |
| `lib/`        | Third party client initialisation and shared utilities only.                                           |
| `types/`      | TypeScript types shared across the project.                                                            |

---

## Data Flow

### UI Mutations (Server Actions)

```
User interaction in component
        ↓
Server Action in actions/
        ↓
InsForge DB write
        ↓
Revalidate or redirect
```

### Agent Operations (API Routes)

```
User clicks Find Jobs
        ↓
API route in app/api/agent/find
        ↓
Calls agent/adzuna.ts
        ↓
Adzuna API returns job listings
        ↓
The model scores each job against user profile
        ↓
Agent writes results to InsForge DB
        ↓
Page data revalidated
```

### Company Research (API Routes)

```
User clicks Research Company on job details page
        ↓
API route in app/api/agent/research
        ↓
Calls agent/research.ts
        ↓
Single Browserbase session opens with Stagehand
        ↓
Finds the company site (search, then guessed domain; ownership-checked)
        ↓
Reads the homepage (staffing-firm check) + up to 3 sub pages, until 75 s
        ↓
The model synthesizes dossier; code enforces grounding
        ↓
Dossier saved to jobs.company_research
        ↓
Page data revalidated
```

### Resume Operations (API Routes)

```
Upload (Feature 06)                Generate (Feature 08)
uploadResume server action         POST /api/resume/generate
        ↓                                   ↓
PDF -> resumes/{uid}/resume.pdf    Reads saved profile; refuses if incomplete
        ↓                                   ↓
resume_pdf_url/key saved           The model rewrites prose only
                                            ↓
                                   @react-pdf/renderer -> Buffer -> File
                                            ↓
                                   resumes/{uid}/generated-resume.pdf
                                            ↓
                                   generated_resume_url/key saved
                                            ↓
                                   Short-lived signed URL returned to browser

The two paths never touch each other’s object or columns.
```

---

## InsForge Database Schema

> **Note:** In the actual schema (`db/migrations/001_initial_schema.sql`), `user_id` columns reference `auth.users(id)` directly rather than `profiles(id)` — the values are identical (`profiles.id` = `auth.users.id`), but this avoids requiring a profiles row to exist before the first agent run. `profiles.id` references `auth.users(id) ON DELETE CASCADE`.

### `profiles`

| Column              | Type        | Notes                                        |
| ------------------- | ----------- | -------------------------------------------- |
| id                  | uuid        | References auth.users                        |
| full_name           | text        |                                              |
| email               | text        | Pre-filled from auth                         |
| phone               | text        |                                              |
| location            | text        | City, country                                |
| current_title       | text        | Most recent job title                        |
| experience_level    | text        | junior / mid / senior / lead                 |
| years_experience    | integer     |                                              |
| skills              | text[]      | Array of skill tags                          |
| industries          | text[]      | Industries worked in                         |
| work_experience     | jsonb       | Array of up to 3 roles                       |
| education           | jsonb       | Degree, field, institution, year             |
| job_titles_seeking  | text[]      | Roles they want                              |
| remote_preference   | text        | remote / onsite / hybrid / any               |
| preferred_locations | text[]      | Optional preferred locations                 |
| salary_expectation  | text        | Optional                                     |
| cover_letter_tone   | text        | formal / casual / enthusiastic               |
| linkedin_url        | text        |                                              |
| portfolio_url       | text        |                                              |
| work_authorization  | text        | citizen / permanent_resident / visa_required |
| resume_pdf_url      | text        | Storage URL of the resume the user UPLOADED  |
| resume_pdf_key      | text        | Storage key of the uploaded resume           |
| generated_resume_url | text       | Storage URL of the app-GENERATED resume      |
| generated_resume_key | text       | Storage key of the generated resume          |
| is_complete         | boolean     | True when all required fields filled         |
| created_at          | timestamptz |                                              |
| updated_at          | timestamptz |                                              |

### `agent_runs`

| Column             | Type        | Notes                        |
| ------------------ | ----------- | ---------------------------- |
| id                 | uuid        |                              |
| user_id            | uuid        | References profiles          |
| status             | text        | running / completed / failed |
| job_title_searched | text        |                              |
| location_searched  | text        |                              |
| jobs_found         | integer     | Jobs this run newly saved    |
| started_at         | timestamptz |                              |
| completed_at       | timestamptz |                              |

### `jobs`

| Column             | Type        | Notes                                          |
| ------------------ | ----------- | ---------------------------------------------- |
| id                 | uuid        |                                                |
| run_id             | uuid        | References agent_runs — null if from URL input |
| user_id            | uuid        | References profiles                            |
| source             | text        | search / url                                   |
| source_url         | text        | Original job listing URL                       |
| external_id        | text        | Provider listing id (Adzuna `id`) — dedup key  |
| external_apply_url | text        | Direct company apply URL                       |
| title              | text        |                                                |
| company            | text        |                                                |
| location           | text        |                                                |
| salary             | text        | If available                                   |
| job_type           | text        | fulltime / parttime / contract                 |
| about_role         | text        | 2-3 sentence summary                           |
| responsibilities   | text[]      | Bullet points                                  |
| requirements       | text[]      | Bullet points                                  |
| nice_to_have       | text[]      | Optional                                       |
| benefits           | text[]      | Optional                                       |
| about_company      | text        | Brief company description                      |
| match_score        | integer     | 0-100 scored against main profile              |
| match_reason       | text        | Model's explanation                            |
| matched_skills     | text[]      | Skills user has that match                     |
| missing_skills     | text[]      | Skills user lacks                              |
| company_research   | jsonb       | Company dossier from research agent            |
| found_at           | timestamptz | When first found — a re-found job keeps it     |

**One row per listing per user** (`db/migrations/005_add_jobs_external_id.sql`):
`UNIQUE (user_id, external_id)` — deliberately not partial, so PostgREST's `on_conflict`
can target it — and `CHECK (source <> 'search' or external_id is not null)`.
`POST /api/agent/find` looks up the ids the user already has, scores only the rest, and
inserts with conflict-ignore (`upsert … ignoreDuplicates`), counting only the rows the
database returns. A re-found job is never re-scored or updated, with one exception: a
row saved **without** a score (scoring failed) is scored on its next appearance and its
four scoring columns are filled in by an update guarded by `match_score IS NULL`, so it
can never overwrite. See `library-docs.md` → Adzuna API → Deduplication.

### `agent_logs`

| Column     | Type        | Notes                            |
| ---------- | ----------- | -------------------------------- |
| id         | uuid        |                                  |
| run_id     | uuid        | References agent_runs            |
| user_id    | uuid        | References profiles              |
| message    | text        | Human readable log entry         |
| level      | text        | info / success / warning / error |
| job_id     | uuid        | Optional — related job           |
| created_at | timestamptz |                                  |

### `ai_usage`

One row per **billed** model action (OpenRouter). Backs the per-user rate limit in
`lib/ai-rate-limit.ts`; SQL in `db/migrations/004_add_ai_usage.sql`.

| Column     | Type        | Notes                                            |
| ---------- | ----------- | ------------------------------------------------ |
| id         | uuid        |                                                  |
| user_id    | uuid        | References auth.users, ON DELETE CASCADE         |
| route      | text        | Route key — `AI_ROUTE` in `lib/ai-rate-limit.ts` |
| created_at | timestamptz | Rolling-window anchor                            |

`route` has **no CHECK constraint**, unlike the other enum-ish columns in this
schema: Features 10 and 13 add AI routes of their own, and a CHECK would make
every one of them a migration. The closed set lives in TypeScript.

RLS: select-own and insert-own only. **No update and no delete policy** — a limit
a user can clear is not a limit. Rows outlive their window and nothing prunes
them; the cleanup statement is in the migration, for a scheduled job when one
exists.

---

## InsForge Storage

| Bucket  | Path                                   | Contents                          |
| ------- | -------------------------------------- | --------------------------------- |
| resumes | resumes/{user_id}/resume.pdf           | The resume the user uploaded      |
| resumes | resumes/{user_id}/generated-resume.pdf | The resume the app generated      |

Access: authenticated users only, own files only. The bucket is **private** —
the stored urls are records, not fetchable links; reads go through a
short-lived signed URL.

**These are two separate objects on purpose.** `resume_pdf_key` is what
Feature 07 extraction reads, so writing a generated resume over it would
destroy the user’s source CV and make extraction re-read the model’s own
output. `context/build-plan.md` Feature 08 says to upsert over
`resume.pdf`; that instruction predates Feature 07 and is superseded.

---

## Authentication

- Provider: InsForge Auth
- Methods: Google OAuth, GitHub OAuth
- Protected routes: /dashboard, /profile, /find-jobs, /find-jobs/[id]
- Public routes: /, /login
- Proxy in `proxy.ts` (Next.js 16 renamed `middleware` → `proxy`) checks session on every protected route via `updateSession` from `@insforge/sdk/ssr`
- On login → redirect to /dashboard

---

## InsForge Client Pattern

Three separate InsForge entry points — pick the right one for the job.

```typescript
// lib/insforge-client.ts
// Browser-side — used in client components for interactive auth flows and DB reads
import { createBrowserClient } from "@insforge/sdk/ssr";
export const insforge = createBrowserClient({
  baseUrl: process.env.NEXT_PUBLIC_INSFORGE_URL!,
  anonKey: process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY!,
});

// lib/insforge-server.ts
// Server-side READ-ONLY — used in Server Components / actions / route handlers
// when you only need to *read* the current user or query the DB.
// ⚠️ Does NOT write cookies — cannot sign in, sign out, or exchange OAuth codes.
import { createServerClient } from "@insforge/sdk/ssr";
import { cookies } from "next/headers";

export const createInsforgeServer = async () => {
  const cookieStore = await cookies();
  return createServerClient({
    baseUrl: process.env.NEXT_PUBLIC_INSFORGE_URL!,
    anonKey: process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY!,
    cookies: cookieStore,
  });
};

// Cookie-writing auth (sign-in / sign-out / OAuth code exchange)
// Use `createAuthActions` inline inside a Server Action or Route Handler.
import { createAuthActions } from "@insforge/sdk/ssr";
import { cookies } from "next/headers";

async function signOut() {
  const cookieStore = await cookies();
  const authActions = createAuthActions({
    baseUrl: process.env.NEXT_PUBLIC_INSFORGE_URL!,
    anonKey: process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY!,
    cookies: cookieStore, // full read/write cookie store
  });
  await authActions.signOut();
}
```

---

## Browserbase Session Pattern

One Browserbase session per research run, opened through Stagehand 4.2.0 with `browserbase.launch({ apiKey, api_timeout: 120 })` in `lib/stagehand.ts` and closed in `finally`. `api_timeout` is the session's own expiry, a backstop for a function killed mid-run. No project id. Details and measurements: `context/library-docs.md` → Browserbase + Stagehand.

---

## Job Discovery Pattern

**Adzuna API — job search**

```typescript
const response = await fetch(
  `https://api.adzuna.com/v1/api/jobs/us/search/1?` +
    `app_id=${process.env.ADZUNA_APP_ID}&` +
    `app_key=${process.env.ADZUNA_APP_KEY}&` +
    `what=${encodeURIComponent(jobTitle)}&` +
    `where=${encodeURIComponent(location)}&` +
    `category=it-jobs&` +
    `results_per_page=10&` +
    `content-type=application/json`,
);
const data = await response.json();
// data.results — array of job listings
// Each job: title, company.display_name, location.display_name,
//           salary_min, salary_max, description, redirect_url, created
```

---

## Company Research Pattern

`agent/research.ts` → `researchCompany()`, called only by `app/api/agent/research/route.ts`. Stagehand's model calls go to OpenRouter through `createAiClient()` via the `model: { generate }` bridge in `lib/stagehand.ts`, so there is no `OPENAI_API_KEY`. The site is found by Browserbase Search, then a guessed domain, each behind an in-browser ownership check; the Adzuna redirect is not used. Links are chosen in code, never by the model. Browsing stops at 75 s and synthesis (`google/gemini-3.5-flash-lite`) ends by 115 s within `maxDuration = 120`. Grounding rules the prompt was measured to break are enforced in code. The full pattern, dossier shape and measurements: `context/library-docs.md` → Browserbase + Stagehand → Company Research Pattern.

---

## Invariants

Rules the AI agent must never violate:

- API routes contain no UI logic. Components contain no DB logic.
- Agent code in `/agent` never imports from `/components` or `/actions`.
- Server Actions never call agent functions. Agent functions are only called from API routes.
- All InsForge server-side writes use `createInsforgeServer()` — never the browser client.
- No hardcoded hex values or raw Tailwind color classes in components — use CSS variables from ui-tokens.md.
- Every Stagehand step is wrapped in try/catch. A failed step is counted in the run's outcome log (`[agent/research]`) and the run moves on — never thrown to crash it. `agent_logs` has no writer (see the note under the file tree).
- Company research always returns a dossier when browsing fails — the model then writes it from the job posting and the profile, and the dossier has no sources. Only a failed synthesis ends without one, and then the earlier dossier is kept.
- Browserbase sessions are always closed in `finally` (`openBrowser().close()`), and also expire on their own through `api_timeout` — never leave sessions open.
- Always scope InsForge queries to the current user_id — never query without a user filter.
- Adzuna API always includes category=it-jobs — never search without this filter.
- jobs.source is always 'search' or 'url' — never any other value.
