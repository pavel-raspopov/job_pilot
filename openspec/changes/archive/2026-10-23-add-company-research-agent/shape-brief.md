# Shape brief: the Company Research card

`/impeccable shape`, 2026-10-23. It covers task 6.1 and is the input to task 6.2. The layout
was confirmed by the developer: the paired grid.

## Job and audience

**Operate mode.** A candidate opens this before applying or before an interview, to know
who the employer is and what to say. They scan it once and return to it later. Success
means they can find their edge, their gaps and their questions in seconds. The card sits
inside the established "Calm Briefing" world, which is not redesigned.

## Direction

- **Header** (as in `job-details.png`): an `accent-muted` tile, `Building2`, and the h2
  "Company Research"; the action sits on the right and wraps below the title on a phone.
  - **No dossier:** accent primary **Research Company**, with `Search` as in the design.
  - **Dossier present:** secondary **Research again**. Apply Now stays the page's one
    accent action.
  - **In flight:** the button is disabled, reading "Researching…" (Async action buttons).
- **Meta line** under the header, once a dossier exists, in muted text-xs: "Researched
  {relative time} · {n} pages read", or "Researched {time} · written from the job posting".
- **Notices**, using the neutral notice banner with a leading icon, placed above the
  sections:
  - recruiter: "The employer isn't disclosed. {company} is a staffing firm recruiting on
    its behalf.";
  - no website read: "{company}'s website couldn't be read, so this briefing was written
    from the job posting and your profile." Without a company name, the name is left out
    (Company fallback).
- **Sections**, in spec order, with section labels in the MatchScore heading style
  (uppercase text-xs, secondary). Rows are separated by hairline `divide-y`. The DOM order
  is the spec order, so reading order matches:
  1. Company overview, full width, as prose.
  2. Tech stack | Culture, paired from `sm` up. The stack uses neutral pills (the
     Tag-pill look, not removable). Success and accent pills are not used, because those
     mean matched or gap skills on this page. Culture is a bullet list.
  3. Why this role, full width, as prose.
  4. **Your edge**, the focal moment: a full-width `rounded-md bg-accent-muted p-4` block
     with its label in `text-accent`. It is colour *inside* the card, which the
     Color-Inside Rule allows, and the one Iris surface in the dossier.
  5. Gaps to address, full width, as bullets.
  6. Smart questions | Interview prep, paired from `md` up, as bullets.
  7. Sources: a text-xs footer row of External links showing host plus path. No sources
     means no row; the no-website notice already says so.
- **Bullets** are text-sm leading-6 Ink with small muted dot markers, no heavy list chrome.
  An empty section reads "Not stated" in muted text and is never hidden.

## States

| State | Body | Header action |
|---|---|---|
| Idle, no dossier | The existing empty state; copy: "Research {company} from its own website, then get a briefing for this role." | Research Company (primary) |
| In flight, first run | The empty-state tile, "Researching {company}…", and "This can take up to about two minutes." No fake progress steps: the request is one call, and "honest by construction". | Researching… (disabled) |
| In flight, re-run | The old dossier stays visible at `opacity-60` with `aria-busy` (List pending state) | Researching… (disabled) |
| Dossier | As above | Research again (secondary) |
| Error / refusal | Inline form error under the header with the server's text verbatim; any earlier dossier stays | Re-enabled |

A `role="status"` sr-only region, always mounted outside the busy area, announces
"Researching {company}…", "Research complete." or nothing. Errors use `role="alert"`.

## Boundaries

- Tokens only, Inter only, `shadow-card` only, two-tier radius. No new colours: the Iris
  block uses `accent-muted` and `text-accent`.
- No collapse/expand, item caps, tabs or skeletons. Every item is shown.
- `components/job-details/` stays at five files: the card itself becomes the client
  component. Small unexported helpers live inside it.
- The four other job-details components and the page layout are untouched; the page only
  passes `jobId` and the parsed dossier.

## Ranges and responsiveness

Measured dossiers: overview 130–470 characters; stack 0–18 tags; culture 0–14 items;
edge 2–6; gaps 1–3; questions 3–7; prep 3–8; sources 0–4. Long strings must wrap
(`break-words` on prose and pills). At 375 px everything is one column and nothing scrolls
the page body horizontally.
