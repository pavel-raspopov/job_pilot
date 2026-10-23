# Company Research Specification

## Purpose

Researches the company behind one of the signed-in user's saved jobs: finds and reads the
company's own public website, then writes a briefing that connects that research, the job
posting and the user's profile, and saves it with the job.

## Requirements

### Requirement: Research is limited to the signed-in user's own jobs

The system SHALL accept a research request only from a signed-in user and only for a job
that user saved. A request whose job identifier is malformed, names no saved job, or names
a job saved by a different user SHALL be refused with the same not-found response, with
nothing to distinguish the three cases, and SHALL NOT start a browser, call a model,
consume research allowance, or write any job.

#### Scenario: A visitor who is not signed in is refused

- **WHEN** a request to research a job arrives without a signed-in user
- **THEN** it is refused and no browser session or model call is started

#### Scenario: Another user's job is refused as not found

- **WHEN** a signed-in user requests research for a job saved by a different user
- **THEN** the request is refused with the same not-found response as for a job that does
  not exist
- **AND** neither job is changed

#### Scenario: A malformed job identifier is refused as not found

- **WHEN** a signed-in user requests research with an identifier that is not a valid job
  identifier
- **THEN** the request is refused with the not-found response, not with a load failure

### Requirement: Research requires profile signal

A briefing written for the candidate needs a profile, so the system SHALL refuse research
when the user has no saved profile, or a profile with neither skills nor a current title.
The refusal SHALL name what the user must add, and SHALL occur before any rate-limit
decision, so that a user who cannot yet research is told what to fix rather than that they
have researched too often.

#### Scenario: No saved profile is refused with guidance

- **WHEN** a user with no saved profile requests research
- **THEN** the request is refused with a message telling them to save their profile first
- **AND** no browser session and no model call are started

#### Scenario: Prerequisite failures are reported ahead of rate limiting

- **WHEN** a user who has exhausted their research allowance and has no saved profile
  requests research
- **THEN** the message describes the missing profile, not the exhausted allowance

### Requirement: Research is rate limited per user

The system SHALL limit each user to 15 research runs per rolling 24 hours. The limit SHALL
be enforced on the server before any browser session starts, so that it bounds both model
spend and browser usage. A run SHALL consume exactly one unit when it starts, regardless of
how many pages it reads, how many model calls it makes, how many of those calls are
retried, or whether it ends with a dossier. A refusal SHALL tell the user when they may try
again.

#### Scenario: Research beyond the allowance is refused

- **WHEN** a user requests research having used 15 runs in the last 24 hours
- **THEN** the request is refused with a message stating when they may try again
- **AND** no browser session and no model call are started

#### Scenario: A run counts once

- **WHEN** a run reads the homepage and three further pages and retries one model call
- **THEN** it consumes exactly one unit of the user's allowance

#### Scenario: Researching again consumes allowance

- **WHEN** a user researches a job that already has a dossier
- **THEN** that run consumes one unit, like any other

### Requirement: The company's website is found and verified

The system SHALL look for the company's own website by a web search for the company,
falling back to a domain guessed from the company's name. Every candidate, from either
source, SHALL be loaded in a real browser and accepted only if the page belongs to the
named company. A parked or for-sale domain, an unreachable site, or a site belonging to a
different company SHALL be rejected. The system SHALL NOT read the job provider's pages to
find the employer.

When no candidate is accepted, the run SHALL continue without website research.

#### Scenario: A search result is preferred to a guessed domain

- **WHEN** the web search returns the company's own site at a domain the name alone would
  not suggest
- **THEN** that site is verified and researched, and the guessed domain is not tried

#### Scenario: A parked domain is rejected

- **WHEN** the guessed domain loads a page offering the domain for sale
- **THEN** that page is rejected and is not researched, even if its title contains the
  company's name

#### Scenario: No verified site leads to research without a website

- **WHEN** no candidate site is accepted
- **THEN** no website page is read
- **AND** the run still produces a dossier, as for any run without website research

### Requirement: What is read from the company's website

From a verified site, the system SHALL read the homepage, and then at most three further
pages on the same site, chosen from the homepage's own links with about pages preferred to
engineering, then blog, then product pages. It SHALL NOT read pages on other sites and SHALL
NOT read the same page twice. A homepage that yields no summary of what the company does
SHALL be treated as no website research: an empty value, whitespace, or a placeholder such
as "null" SHALL count as no summary.

#### Scenario: About pages are read before other pages

- **WHEN** the homepage links to an about page, a blog and a product page
- **THEN** the about page is read first, and no more than three pages besides the homepage
  are read

#### Scenario: A placeholder summary counts as nothing

- **WHEN** the homepage reading returns the text "null" for what the company does
- **THEN** the run proceeds as though no website research was found

### Requirement: Staffing-firm postings are researched honestly

When reading the homepage shows that the company's main business is placing candidates
with client employers, the system SHALL record that the job was posted by a staffing firm,
SHALL NOT read further pages of that firm's site, and the dossier SHALL say that the
employer is not disclosed. The dossier SHALL NOT present the staffing firm's culture,
values or technology as the employer's, SHALL take any culture or technology only from the
posting itself, and SHALL aim its questions at learning about the undisclosed employer and
the role.

#### Scenario: A recruiter's posting is flagged and not explored

- **WHEN** a job posted by a staffing firm is researched
- **THEN** the dossier records that it was posted by a recruiter
- **AND** only the firm's homepage is read

#### Scenario: The recruiter is not described as the employer

- **WHEN** the dossier for a staffing-firm posting is written
- **THEN** it states the employer is not disclosed
- **AND** its tech stack and culture contain only what the posting states, and are empty
  when the posting states none

### Requirement: Research runs within a fixed time budget

The system SHALL stop reading websites at a fixed deadline after the request starts and
SHALL then write the dossier from whatever was gathered, so that a slow site never prevents
a dossier. A browsing step SHALL start only if it can finish before that deadline. The
whole request SHALL complete within the server's time limit for the route. Every browser
session the run opens SHALL be ended when the run finishes, whether it succeeds or fails,
and SHALL also be bounded by an automatic expiry in case the server is stopped mid-run.

#### Scenario: A slow site shortens the research, not the result

- **WHEN** the homepage and one further page take until the browsing deadline
- **THEN** no further page is started
- **AND** a dossier is written from the two pages read, and lists only those two as sources

#### Scenario: The browser session is always ended

- **WHEN** a run ends, with or without a dossier
- **THEN** its browser session has been ended

### Requirement: The dossier's contents

A dossier SHALL contain: a company overview; the tech stack; the culture; why this role
exists; the candidate's edge for this role; the candidate's gaps, each reframed as a
strategy; questions for the candidate to ask; topics to prepare for interview; the sources
read; whether the job was posted by a recruiter; and when the research was done.

The sources SHALL be exactly the web pages that were read, and SHALL be empty when no
website was read. Whether the job was posted by a recruiter and when the research was done
SHALL be recorded by the system, not written by the model. The edge and the gaps SHALL
refer to the candidate's actual skills and work history.

#### Scenario: Sources are the pages actually read

- **WHEN** a run reads the homepage and an about page
- **THEN** the dossier's sources are exactly those two addresses

#### Scenario: A dossier without website research says so

- **WHEN** a run reads no website
- **THEN** the dossier has no sources
- **AND** its overview says what it inferred from the posting

### Requirement: The dossier is grounded in what was read

Every claim the dossier makes about the company SHALL come from the website pages read or
from the job posting. The posting is a short excerpt, and the dossier SHALL NOT claim
details of the role that the excerpt does not contain. The tech stack SHALL contain only
technologies named in the pages read or in the posting; the skills the candidate was
matched on describe the candidate, and SHALL NOT appear in the company's tech stack unless
the company's pages or the posting name them.

#### Scenario: The candidate's skills do not become the company's stack

- **WHEN** a posting names no technologies, the company's pages name only Envoy, and the
  candidate matched on React and TypeScript
- **THEN** the dossier's tech stack lists Envoy and does not list React or TypeScript

#### Scenario: An unsupported technology is removed

- **WHEN** the model lists a technology that appears in neither the pages read nor the
  posting
- **THEN** that technology is not in the saved dossier

### Requirement: The dossier is saved with the job

A completed dossier SHALL be saved with the user's job, replacing any earlier dossier for
that job, and SHALL be returned to the user in the same response. A run that does not
complete a dossier SHALL leave any earlier dossier unchanged.

#### Scenario: A dossier survives a reload

- **WHEN** research completes and the user reloads the job's details page
- **THEN** the saved dossier is shown

#### Scenario: A failed run keeps the earlier dossier

- **WHEN** a job already has a dossier and a new run fails without completing one
- **THEN** the earlier dossier is still saved and shown

### Requirement: Research failures are reported, not thrown

When website research fails for any reason, including the browser service being
unavailable, the system SHALL still write a dossier from the posting and the profile. When
the dossier itself cannot be written, the system SHALL retry once if time allows, and
otherwise SHALL tell the user research failed and they may try again. The user SHALL never
see a raw error, a stack trace, or a provider's message, and the server SHALL record which
step failed, as counts and reasons, without page content or profile data.

#### Scenario: A browser failure still produces a dossier

- **WHEN** the browser session cannot be started
- **THEN** the user receives a dossier written from the posting and the profile, with no
  sources

#### Scenario: A model failure is reported plainly

- **WHEN** the dossier cannot be written within the time limit
- **THEN** the user is told research failed and may try again
- **AND** no partial dossier is saved

### Requirement: Research activity is instrumented

The system SHALL record one `company_researched` analytics event for each saved dossier,
carrying the user, the job and the company, and attributed to the user. Dossiers written
without website research, and dossiers for staffing-firm postings, SHALL be counted. A
refused request or a run that saves no dossier SHALL NOT be counted. An analytics failure
SHALL NOT fail a run whose dossier is already saved.

#### Scenario: A saved dossier is counted once

- **WHEN** a run saves a dossier
- **THEN** exactly one research event is recorded for it

#### Scenario: A refused or failed run is not counted

- **WHEN** a request is refused, or a run ends without saving a dossier
- **THEN** no research event is recorded

#### Scenario: Analytics failure does not fail research

- **WHEN** recording analytics fails after the dossier was saved
- **THEN** the user still receives the dossier

### Requirement: Browser credentials are never exposed

The system SHALL read the browser service's credentials on the server only, and SHALL NOT
include them in any client bundle, log line, user-facing message, or committed file. When
the credential is absent, research requests SHALL be refused as unavailable without
consuming allowance, and pages that do not perform research SHALL continue to load
normally.

#### Scenario: A missing credential refuses research without charge

- **WHEN** the browser credential is not configured and a user requests research
- **THEN** the user is told research is unavailable
- **AND** no allowance is consumed and no model call is made

#### Scenario: A missing credential does not break unrelated pages

- **WHEN** the browser credential is not configured
- **THEN** the job list, job details and profile pages load normally
