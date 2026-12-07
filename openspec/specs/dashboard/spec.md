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

#### Scenario: Four cards in order

- **WHEN** the dashboard renders
- **THEN** the cards read Total Jobs Found, Avg. Match Rate, Companies Researched and Jobs
  This Week, from first to last

#### Scenario: No average is shown as a dash

- **WHEN** the Avg. Match Rate card has no value
- **THEN** it shows a dash, not "0%"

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
data" caption. The marked sections are the stat cards, Recent Activity and each of the
three charts. The incomplete-profile banner always reflects real data and SHALL NOT carry
the caption.

#### Scenario: Mock sections are marked

- **WHEN** the dashboard renders sections whose data is not the user's
- **THEN** each of those sections shows a "Sample data" caption

#### Scenario: The banner is not marked

- **WHEN** the incomplete-profile banner is shown
- **THEN** it carries no "Sample data" caption

### Requirement: The dashboard works at phone width

The dashboard SHALL be usable at a 375px-wide viewport without horizontal page scrolling.
The stat cards and the chart cards SHALL stack into a single column at that width.

#### Scenario: Phone width

- **WHEN** the dashboard is viewed 375px wide
- **THEN** every card is full width in one column and the page does not scroll
  horizontally
