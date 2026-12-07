# JobPilot

An AI job-hunting assistant. Set up a profile once — or let it read your resume
for you — then search for jobs and get every listing scored against your actual
skills. For the ones worth applying to, an agent browses the company's own site
and writes a research dossier: what they do, their stack, where you stand out,
and what to ask in the interview.

![Walkthrough: homepage, dashboard, scored job list, job details and a company research dossier](docs/demo.gif)

<sub>Recorded from a local run with real data. The match reasoning and the
candidate-specific parts of the dossier are blurred because they quote the
author's own profile.</sub>

> Built as a portfolio project to show full-stack AI-agent engineering: a typed
> Next.js app, a Postgres backend locked down with row-level security, three
> model-backed pipelines, and a browser agent — each with explicit cost,
> latency and failure budgets.

## What it does

- **Resume → profile.** Upload a PDF; a model extracts your experience, skills
  and education into the profile form for you to review. LinkedIn links are
  read from the PDF's own link annotations, not guessed from text.
- **Profile → resume.** Generate a clean one-page PDF resume from the saved
  profile, rendered server-side with `@react-pdf/renderer` and re-laid out
  at tighter densities until it fits the page.
- **Job discovery and scoring.** Search Adzuna by title and location. Every
  listing is scored 0–100 against your profile with a reason and
  matched/missing skills. Listings are de-duplicated per user by a database
  constraint, so repeat searches never re-bill or re-score.
- **Filter, sort, paginate** — all server-side and URL-driven, so every view is
  linkable and the back button works.
- **Company research agent.** A Browserbase session driven by Stagehand finds
  and reads the company's site, then a model synthesises a structured dossier,
  grounded in the pages it read and listing its sources.
- **Dashboard.** Stat cards, recent activity and charts computed from your own
  data — no sample data anywhere.

## Architecture

```mermaid
flowchart TB
  B["Browser"] -->|"pages, Server Actions"| N["Next.js 16 App Router"]
  N -->|"as the signed-in user"| I
  N --> X
  N -.->|"analytics"| P["PostHog"]
  subgraph I["InsForge"]
    AU["OAuth: Google, GitHub"]
    DB[("Postgres + RLS")]
    ST[("Private resume storage")]
  end
  subgraph X["External services"]
    A["Adzuna job search"]
    O["OpenRouter: Gemini models"]
    BB["Browserbase + Stagehand"]
  end
```

- **Every database call runs as the signed-in user.** The server never uses an
  admin key; row-level security on every table (and a path-prefix policy on the
  storage bucket) is the authorisation layer, and the application checks
  ownership again on top.
- **AI routes have budgets.** A per-user rate limit is *reserved* before any
  paid work (so parallel requests cannot all slip under the cap), and each
  model call gets a timeout derived from the route's remaining `maxDuration`,
  so a slow provider degrades to a fallback instead of a killed function.
- **OAuth uses PKCE bound to the browser** via a short-lived httpOnly cookie,
  and the callback origin is pinned by configuration, never by request headers.

More detail: [`context/architecture.md`](context/architecture.md) ·
data model: [`db/migrations/`](db/migrations/).

## Tech stack

| | |
| --- | --- |
| App | Next.js 16 (App Router, Server Actions, `proxy.ts`), React 19, TypeScript strict |
| Styling | Tailwind CSS v4, design tokens in `app/globals.css` (WCAG AA text contrast) |
| Backend | [InsForge](https://insforge.dev) — Postgres with RLS, OAuth (Google, GitHub), storage |
| AI | OpenRouter → Gemini 2.5/3.5 Flash-Lite and 3.7 Flash, tool-calling with zod-validated output |
| Agent | Browserbase + Stagehand 4 |
| Jobs | Adzuna API |
| Charts / PDF | Recharts 3, `@react-pdf/renderer` |
| Analytics | PostHog (server-side capture, reverse-proxied client) |

## How it was built

The project was built feature by feature with AI coding agents, under a
spec-driven workflow rather than free-form prompting:

- **[OpenSpec](https://github.com/Fission-AI/OpenSpec)** — every feature starts
  as a proposal with requirements, a design and a task list, agreed before code
  is written. The living specs are in [`openspec/specs/`](openspec/specs/); the
  [`openspec/changes/archive/`](openspec/changes/archive/) folder holds each
  change's full reasoning.
- **An adversarial review after every feature** (`.agents/skills/feature-review`):
  plan alignment, architecture and design-system integrity, and production
  readiness — attacking failure paths, concurrency and cross-user access rather
  than re-reading the happy path.
- **One skill source, three editors.** `.agents/skills/` is the single source of
  truth, mostly adapted from open-source skill collections (upstreams in
  [`skills-lock.json`](skills-lock.json)). `npm run sync:agents` generates the
  Claude Code, Cursor and Cline copies, which are not committed.
- **Context docs as the binding authority** — [`context/`](context/) holds the
  build plan, architecture, code standards, UI tokens and a progress tracker
  with every decision and its reason.

## Running locally

Requirements: Node 20+, an InsForge project, and API keys for Adzuna,
OpenRouter and Browserbase (PostHog optional).

```bash
git clone https://github.com/pavel-raspopov/job_pilot.git
cd job_pilot
npm install
cp .env.example .env.local   # then fill it in
```

1. Apply `db/migrations/*.sql` to your InsForge Postgres **in order**
   (001 → 006). Each file is re-runnable.
2. Create a private storage bucket named `resumes`.
3. Enable Google and/or GitHub OAuth in InsForge with
   `http://localhost:3000/callback` as an allowed redirect.
4. `npm run dev` and open <http://localhost:3000>.

In production, set `NEXT_PUBLIC_APP_URL` — sign-in refuses to start without it.

| Script | |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js |
| `npm run lint` | ESLint |
| `npm run sync:agents` | Regenerate the per-editor skill trees from `.agents/skills/` |

There is no automated test suite; each change was verified with lint, a
production build, live database checks and a manual click-through, recorded in
[`context/progress-tracker.md`](context/progress-tracker.md).

## Known limitations

- Searches cover four Adzuna markets (US, UK, Canada, Australia) and the first
  page of results.
- InsForge, the backend provider, is winding down its hosted service; the app's
  auth, database and storage depend on it.
- Company research is limited per user per day, because each run uses a paid
  remote browser session and model calls.

## Credits

The project started from a JavaScript Mastery course. The product brief, the UI
mockups in [`context/designs/`](context/designs/) and the homepage artwork come
from it, and several of the agent skills are adapted from JavaScript Mastery's
open-source collection (sources in [`skills-lock.json`](skills-lock.json)).

## License

[MIT](LICENSE)
