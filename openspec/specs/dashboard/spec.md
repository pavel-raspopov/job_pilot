# Dashboard Specification

## Purpose

Gives a signed-in user one overview page of their job search: headline numbers, what
happened recently, and charts of their search and research activity, along with a prompt
to finish their profile when it is incomplete.

## Requirements

### Requirement: The dashboard is shown only to a signed-in user

The system SHALL show the dashboard only to a signed-in user. A visitor who is not signed
in SHALL be sent to sign in, as for every other authenticated page. The page SHALL have a
level-one heading naming it "Dashboard" for assistive technology, even where no heading
is visible.

#### Scenario: A signed-in user sees the dashboard

- **WHEN** a signed-in user opens `/dashboard`
- **THEN** the stat cards, the Recent Activity card and the three charts are shown

#### Scenario: A visitor who is not signed in is sent to sign in

- **WHEN** a visitor who is not signed in opens `/dashboard`
- **THEN** they are sent to the sign-in page

### Requirement: Incomplete-profile banner

When the signed-in user's profile is missing at least one required field, the dashboard
SHALL show a banner above every other section. The banner SHALL say the profile needs
attention, list the missing fields, and link to the profile page. Completeness SHALL be
judged by the same rule the profile page uses for its own banner, so the two pages never
disagree. A user with no saved profile SHALL be treated as missing every required field.

When no required field is missing, the banner SHALL NOT be shown. When the profile cannot
be read, the banner SHALL NOT be shown and the rest of the page SHALL still render.

#### Scenario: An incomplete profile shows the banner

- **WHEN** a signed-in user whose profile has no phone number opens the dashboard
- **THEN** the banner is shown first, lists Phone among the missing fields, and links to
  `/profile`

#### Scenario: A complete profile hides the banner

- **WHEN** a signed-in user whose profile has every required field opens the dashboard
- **THEN** no banner is shown

#### Scenario: The dashboard and profile page agree

- **WHEN** the same user opens the dashboard and then the profile page
- **THEN** both show the banner, or neither does, and both list the same missing fields

#### Scenario: A profile read failure does not break the page

- **WHEN** the profile cannot be read
- **THEN** no banner is shown and the stat cards, activity and charts still render

### Requirement: Stat cards

The dashboard SHALL show four stat cards, in this order: Total Jobs Found, Avg. Match
Rate, Companies Researched, and Jobs This Week. Each card SHALL show a label, a number
and a one-line subtitle. Avg. Match Rate SHALL be shown as a whole-number percentage.
Total Jobs Found and Avg. Match Rate SHALL be able to show a "vs last week" trend chip.
A positive trend SHALL use the success colour tokens, and a negative or zero trend SHALL
use a neutral token. A card with no average to show SHALL display a dash, never 0%.

Every number SHALL be computed from the signed-in user's own saved jobs only, and never
from another user's:

- **Total Jobs Found** SHALL be the number of the user's saved jobs.
- **Avg. Match Rate** SHALL be the mean match score of the user's scored jobs. Jobs
  without a score SHALL NOT count towards it. With no scored job, the card SHALL show a
  dash.
- **Companies Researched** SHALL be the number of distinct companies among the user's
  researched jobs. Company names SHALL be compared ignoring surrounding whitespace and
  letter case.
- **Jobs This Week** SHALL be the number of the user's jobs first found within the last 7
  days, counted back from the moment the page is rendered. A job found again keeps the
  time it was first found.

"7 days ago" in the trend rules below is the same rolling point in time:

- The **Total Jobs Found** trend SHALL be the percentage growth of the total since 7 days
  ago, counting the jobs first found at or before that point. When there were none, the
  card SHALL show no chip and SHALL show its subtitle instead.
- The **Avg. Match Rate** trend SHALL be the change in percentage points between the
  current average and the average of the scored jobs first found at or before 7 days
  ago. When either average does not exist, the card SHALL show no chip and SHALL show
  its subtitle instead.
- A trend SHALL never be shown as infinite or as not-a-number.

When the user's jobs cannot be read, every card SHALL show a dash with no chip, and the
section SHALL say that the stats are unavailable. The rest of the dashboard SHALL still
render. A user with no saved jobs SHALL see zeros and a dash for the average, which is
not a failure.

#### Scenario: Four cards in order

- **WHEN** the dashboard renders
- **THEN** the cards read Total Jobs Found, Avg. Match Rate, Companies Researched and Jobs
  This Week, from first to last

#### Scenario: No average is shown as a dash

- **WHEN** the Avg. Match Rate card has no value
- **THEN** it shows a dash, not "0%"

#### Scenario: The cards show the user's own numbers

- **WHEN** a signed-in user with saved jobs opens the dashboard
- **THEN** each card's number equals the same figure counted directly from that user's
  saved jobs in the database

#### Scenario: Unscored jobs do not lower the average

- **WHEN** a user has jobs scored 80 and 60 and one job with no score
- **THEN** Avg. Match Rate shows 70%, and Total Jobs Found shows 3

#### Scenario: A company researched twice counts once

- **WHEN** a user has researched two jobs at "Stripe" and one at " stripe "
- **THEN** Companies Researched shows 1

#### Scenario: Total trend against a week ago

- **WHEN** a user had 50 jobs 7 days ago and has 60 now
- **THEN** Total Jobs Found shows a "+20%" chip in the success colours

#### Scenario: No jobs a week ago shows the subtitle

- **WHEN** every one of a user's jobs was first found within the last 7 days
- **THEN** Total Jobs Found shows its subtitle and no trend chip

#### Scenario: Average trend in points

- **WHEN** the average of the jobs a user had 7 days ago was 72 and the current average
  is 69
- **THEN** Avg. Match Rate shows a "-3%" chip in the neutral colours

#### Scenario: A user with no jobs

- **WHEN** a signed-in user with no saved jobs opens the dashboard
- **THEN** Total Jobs Found, Companies Researched and Jobs This Week show 0, Avg. Match
  Rate shows a dash, no trend chip is shown, and no unavailable notice is shown

#### Scenario: A failed read is not shown as zeros

- **WHEN** the user's jobs cannot be read
- **THEN** every card shows a dash with no chip, the section says the stats are
  unavailable, and Recent Activity and the charts still render

### Requirement: Recent activity

The dashboard SHALL show a Recent Activity card listing at most ten entries, newest first.
Each entry SHALL be a job search ("Found N jobs for {job title}") or a company research
("Researched {company}"). Each entry SHALL have a relative time and a coloured dot. Every
job-search entry SHALL use the success colour, and every research entry SHALL use the info
colour. The dot SHALL be decorative, so an entry's meaning never depends on colour alone.
When there are no entries, the card SHALL say there is no activity yet and point the user
to Find Jobs.

#### Scenario: Entries carry their type's colour

- **WHEN** the activity list holds both job-search and research entries
- **THEN** every job-search dot uses the success colour and every research dot uses the
  info colour

#### Scenario: Empty activity

- **WHEN** there are no activity entries
- **THEN** the card shows an empty state with a link to `/find-jobs` instead of an empty
  list

### Requirement: Analytics charts

The dashboard SHALL show three charts, each in its own card with a visible title:

- Company Research Activity, a bar chart of research count per weekday, Monday to Sunday;
- Jobs Found Over Time, an area line chart of jobs found per weekday, Monday to Sunday;
- Match Score Distribution, a bar chart of job count per score band: 50–60%, 60–70%,
  70–80%, 80–90% and 90–100%.

Chart colours SHALL come from the project's colour tokens. Each chart SHALL have a text
alternative that conveys its data to assistive technology. A chart whose data is empty,
or all zero, SHALL show an empty-state message in place of the chart, never empty axes.

#### Scenario: Three titled charts

- **WHEN** the dashboard renders
- **THEN** cards titled Company Research Activity, Jobs Found Over Time and Match Score
  Distribution are shown, each containing a chart

#### Scenario: A chart's data is readable without the chart

- **WHEN** a screen-reader user reaches a chart
- **THEN** each category and its value are available as text

#### Scenario: An empty chart shows an empty state

- **WHEN** a chart's data has no non-zero value
- **THEN** its card shows an empty-state message instead of the chart

### Requirement: Sample data is marked

Until a section shows the signed-in user's real data, it SHALL carry a visible "Sample
data" caption. The marked sections are Recent Activity and each of the three charts. The
stat cards and the incomplete-profile banner always reflect real data and SHALL NOT carry
the caption.

#### Scenario: Mock sections are marked

- **WHEN** the dashboard renders sections whose data is not the user's
- **THEN** each of those sections shows a "Sample data" caption

#### Scenario: The banner is not marked

- **WHEN** the incomplete-profile banner is shown
- **THEN** it carries no "Sample data" caption

#### Scenario: The stat cards are not marked

- **WHEN** the stat cards render, whether from the user's data or after a failed read
- **THEN** they carry no "Sample data" caption

### Requirement: The dashboard works at phone width

The dashboard SHALL be usable at a 375px-wide viewport without horizontal page scrolling.
The stat cards and the chart cards SHALL stack into a single column at that width.

#### Scenario: Phone width

- **WHEN** the dashboard is viewed 375px wide
- **THEN** every card is full width in one column and the page does not scroll
  horizontally
