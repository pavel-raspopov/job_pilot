## MODIFIED Requirements

### Requirement: Recent activity

The dashboard SHALL show a Recent Activity card listing the signed-in user's own activity,
newest first, at most ten entries. Entries SHALL be computed from that user's data only,
never from another user's. Each entry SHALL be one of two types:

- **A job-search entry** for each of the user's job searches that completed. It SHALL
  read "Found N new jobs for {job title}", where N is the number of jobs that search newly
  saved, and "job" is singular when N is 1. A search that saved no new job SHALL still be
  listed, as "Found 0 new jobs for {job title}". Its time SHALL be when the search
  completed.
- **A research entry** for each of the user's jobs that has saved company research. It
  SHALL read "Researched {company}". A job saved with no company name SHALL still be
  listed, reading "Researched Company not provided", the wording the job list and job
  page use for that job. Its time SHALL be when that research was saved.
  Researching the same job again SHALL leave one entry for that job, at the newer time.
  Research for two jobs at the same company SHALL be two entries.

A search that failed or is still running SHALL NOT be listed. An entry whose time is
unknown SHALL NOT be listed. When two entries share the same time, the same entries SHALL
be listed, in the same order, on every render. An entry's text SHALL wrap inside the card
however long the job title or company name is, so it never widens the page.

Each entry SHALL have a relative time and a coloured dot. Every job-search entry SHALL use
the success colour, and every research entry SHALL use the info colour. The dot SHALL be
decorative, so an entry's meaning never depends on colour alone.

When the user has no listed entries, the card SHALL say there is no activity yet and point
the user to Find Jobs. When the user's searches or research cannot be read, the card SHALL
say that activity is unavailable instead of listing entries or showing the empty state. The
rest of the dashboard SHALL still render.

#### Scenario: Entries carry their type's colour

- **WHEN** the activity list holds both job-search and research entries
- **THEN** every job-search dot uses the success colour and every research dot uses the
  info colour

#### Scenario: The card shows the user's own activity

- **WHEN** a signed-in user with completed searches and researched jobs opens the
  dashboard
- **THEN** the entries are that user's ten newest completed searches and research entries
  together, newest first, and they match the same records read directly from the database

#### Scenario: Searches and research are interleaved by time

- **WHEN** a user completed a search 10 minutes ago, researched a company 1 hour ago, and
  completed another search 2 hours ago
- **THEN** the card lists the 10-minute search, then the research, then the 2-hour search

#### Scenario: Only the ten newest entries are shown

- **WHEN** a user has eight completed searches and six researched jobs
- **THEN** the card shows ten entries, the newest of the fourteen

#### Scenario: A search with no new jobs is listed

- **WHEN** a user's completed search for "React Developer" saved no new job
- **THEN** the card lists "Found 0 new jobs for React Developer"

#### Scenario: One new job is singular

- **WHEN** a user's completed search for "Frontend Engineer" saved one new job
- **THEN** the card lists "Found 1 new job for Frontend Engineer"

#### Scenario: Research on a job with no company is listed

- **WHEN** a user researches a job that was saved with no company name
- **THEN** the card lists "Researched Company not provided" at the time of that research

#### Scenario: A long title wraps

- **WHEN** a user's completed search was for a 100-character job title with no spaces
- **THEN** its entry wraps inside the Recent Activity card and the dashboard does not
  scroll horizontally at 375px wide

#### Scenario: Failed and running searches are not listed

- **WHEN** a user has one failed search and one search still running
- **THEN** neither appears in the card

#### Scenario: Re-researching a job keeps one entry

- **WHEN** a user researches the same job twice
- **THEN** the card lists one research entry for that job, at the time of the second
  research

#### Scenario: Empty activity

- **WHEN** a user has no completed search and no researched job
- **THEN** the card shows an empty state with a link to `/find-jobs` instead of an empty
  list, and no unavailable message

#### Scenario: A failed read is not shown as empty

- **WHEN** the user's searches or researched jobs cannot be read
- **THEN** the card says activity is unavailable, shows neither entries nor the empty
  state, and the stat cards and charts still render

### Requirement: Sample data is marked

Until a section shows the signed-in user's real data, it SHALL carry a visible "Sample
data" caption. The marked sections are the three charts. The stat cards, Recent Activity
and the incomplete-profile banner always reflect real data and SHALL NOT carry the
caption.

#### Scenario: Mock sections are marked

- **WHEN** the dashboard renders sections whose data is not the user's
- **THEN** each of those sections shows a "Sample data" caption

#### Scenario: The banner is not marked

- **WHEN** the incomplete-profile banner is shown
- **THEN** it carries no "Sample data" caption

#### Scenario: The stat cards are not marked

- **WHEN** the stat cards render, whether from the user's data or after a failed read
- **THEN** they carry no "Sample data" caption

#### Scenario: Recent Activity is not marked

- **WHEN** the Recent Activity card renders, with entries, empty, or after a failed read
- **THEN** it carries no "Sample data" caption
