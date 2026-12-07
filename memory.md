# Memory — Pre-portfolio hardening and GitHub release

Last updated: 2026-12-07

## What was built

A whole-project adversarial review (five parallel reviewers, one per feature group) and
fixes for everything it found. The full list, with reasons and verification, is the
"Pre-portfolio hardening (2026-12-07)" entry in `context/progress-tracker.md`.

- **New files:**
  - `lib/auth-flow.ts`: PKCE and return-path cookies, `safeReturnPath`, and the fixed
    `LOGIN_ERRORS` codes.
  - `db/migrations/006_harden_pre_portfolio.sql`.
  - `.env.example`, `LICENSE` (MIT), and `docs/demo.gif`, the README walkthrough.
- **Auth:**
  - `actions/auth.ts` stores the PKCE verifier in an httpOnly cookie.
  - `app/(auth)/callback/route.ts` refuses a callback that has no verifier.
  - The login page reads error codes only.
  - `proxy.ts` adds `next=` to the login redirect and no longer matches `/ingest`
    or image requests.
- **AI routes** (extract, generate, find):
  - `reserveAiCall` is called before any paid work.
  - Every model call gets a timeout derived from the route's deadline.
  - `lib/ai-client.ts` validates `tool_calls`.
  - `recordAiCall` is deleted.
- **Research:**
  - A per-job lock on `jobs.research_started_at`; a second run gets 409.
  - The rate limit fails closed when the `ai_usage` store errors.
  - The save checks that a row changed.
  - The research card handles non-JSON responses.
- **Profile:**
  - `profile_completed` fires once per user, via `completion_tracked_at`.
  - A failed profile read shows an error card instead of the form.
  - try/finally around save and upload.
  - Field-level aria errors, a remove-role button, and stricter validation.
  - LinkedIn link canonicalisation in `lib/pdf-links.ts`.
- **Dashboard:** a single "researched" predicate in `lib/dashboard-jobs.ts`, used by
  stats, activity and charts.
- **UI:**
  - `NavbarNav` mobile menu and prefix-based active state.
  - `getSessionUser()` in `lib/insforge-server.ts`, cached per request.
  - PostHog identify sends the user id only.
  - Tokens: `text-muted` is `#6a7282` and `error` is `#dc2626`, both to meet WCAG AA.
  - Homepage: the fabricated testimonial is gone and the Terms/Privacy links are removed.
- **Repo:**
  - `README.md` rewritten.
  - `posthog-setup-report.md` deleted; `skill-observations/` untracked and gitignored.
  - `public/images/agnet-log.png` renamed to `agent-log.png`; `user-icon.png` deleted.
  - The README architecture diagram is redrawn top-down. GitHub shrank the old
    left-to-right row until it was unreadable, and its viewer could pan it out of view.
  - The generated editor trees are untracked and gitignored: `.claude/skills`,
    `.claude/commands`, `.cursor/skills` and `.clinerules/workflows`, 394 files that
    are still on disk.

## Decisions made

- **Portfolio only, no production hosting** (the developer's decision). The README shows
  the walkthrough GIF; there is no live-demo link.
- **Companies Researched counts distinct companies**, per
  `openspec/specs/dashboard/spec.md`. The chart and activity count per job.
- **Production sign-in requires `NEXT_PUBLIC_APP_URL`.** Development falls back to the
  `host` header.
- **No OpenSpec change was written for the hardening.** The record is the tracker entry.
- **Generated skill trees are not committed** (the developer's decision): they were
  third-party noise on the portfolio.
  - `.agents/skills/`, `skills-lock.json` and `.cursor/commands/` stay tracked.
    `.cursor/commands/` is the sync script's source for the commands.
  - On a fresh clone, run `npm run sync:agents`, then reinstall the skills that live
    only in the editor trees: `impeccable`, PostHog's `integration-nextjs-app-router`
    and `task-observer`.

## Problems solved

- **Raw SQL DDL is not picked up by the InsForge API.** DDL run through `run-raw-sql`
  does not reload the schema cache, and `NOTIFY pgrst` does not reach it.
  - Apply schema changes through the migrations API: POST `/api/database/migrations`
    with `{version, name, sql}`, or `insforge db migrations up`.
  - 006 is recorded as `20261207000006`.
  - A scratch script that calls the API with `INSFORGE_API_KEY` and
    `INSFORGE_API_BASE_URL` works; both are in the shell environment.
- **The InsForge records API rejects any `or=` filter on a PATCH** with 42703, even on
  long-standing columns. Never use `.or()` on `.update()`; split it into separate
  conditional updates.
- **Read the dev server's real errors in `.next/dev/logs/next-development.log`.** SDK
  errors serialise there as `{}`, so log `.message` and `.code` explicitly.
- **The GIF:** frames are 800×499 JPEG screenshots from the Browser pane at a 1280×800
  viewport. `gifenc` and `jpeg-js` live in the scratchpad, not the project.

## Current state

- **Checks:** lint, `tsc` and build pass.
- **Verified live:** dashboard numbers equal SQL; the research lock returns 409 and
  costs nothing; a forged callback lands on `expired`; `next=` survives sign-in;
  the mobile menu works. The developer confirmed sign-in works.
- **Not verified live:**
  - parallel-burst rate limits and the deadline fallbacks (they would spend credit);
  - profile save paths;
  - the null-salary dash.
- This work is committed and pushed to `main`. The GitHub About section has a
  description and 13 topics, and the website field is empty.

## Next session starts with

Nothing is pending in the build plan. Possible follow-ups:
- upload Stagehand's extension and set `BROWSERBASE_EXTENSION_ID`;
- a burst test of the rate limits on a throwaway account;
- the open questions below.

## Open questions

- Browserbase capacity errors are indistinguishable from other launch failures, because
  Stagehand rethrows a generic error. The card says the website could not be read.
- A refilled score (`fillMissingScores`) does not re-emit `job_found`.
- Last-writer-wins across two profile tabs.
- InsForge is winding down. Auth, the database and storage depend on it.
- Only four markets and Adzuna's first results page are searched.

## Testing notes

- **Sign-in:** never automate it. Never save or edit the developer's live profile.
- **Dev server:**
  - Another session's server may already be on :3000 from this folder.
  - Open it with `preview_start` `url: http://localhost:3000/…`; it hot-reloads this
    folder.
  - Its log is `.next/dev/logs/next-development.log`.
- **To test the research lock for free:** set `research_started_at = now()` by SQL,
  POST, and expect 409; then clear the lock.
  - A lock older than 180 s counts as stale, and the route claims it and **runs a
    billed research**.
- **Browser pane:**
  - Timers are throttled; wait with a `MessageChannel` loop.
  - Remove `nextjs-portal` before taking screenshots.
  - Reset any emulated viewport with preset `desktop`.
- **Line endings:** `core.autocrlf=true`. Edit through a node script that keeps each
  file's EOL; git normalises the rest.
- **Secrets:** never print `.env.local` values. Never commit `backups/`, `.insforge/`
  or `assets/`.
