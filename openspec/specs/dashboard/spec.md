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
section SHALL say that the stats are unavailable. The charts are drawn from the same jobs
and SHALL say that they are unavailable too. Recent Activity and the rest of the dashboard
SHALL still render. A user with no saved jobs SHALL see zeros and a dash for the average,
which is not a failure.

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
  unavailable, each chart says it is unavailable, and Recent Activity still renders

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

### Requirement: Analytics charts

The dashboard SHALL show three charts, each in its own card with a visible title and a
one-line subtitle naming its time range. Every chart SHALL be computed from the signed-in
user's own saved jobs only, never from another user's, and from the same read of those
jobs as the stat cards. A day SHALL be a calendar day in UTC, and "today" SHALL be the
UTC day on which the page is rendered.

- **Company Research Activity** SHALL be a bar chart of the user's researched jobs per day
  for the 7 days ending today, oldest first, each day labelled by its weekday. A job SHALL
  count on the day its research was saved. Researching the same job again SHALL count it
  once, on the newer day. Two jobs at the same company SHALL count twice. Its subtitle
  SHALL read "Last 7 days".
- **Jobs Found Over Time** SHALL be an area line chart of the user's jobs per day for the 30
  days ending today, oldest first, each day labelled by month and day. A job SHALL count
  on the day it was first found. A job found again SHALL keep that day. Its subtitle SHALL
  read "Last 30 days". The axis SHALL label only some of the days where all 30 do not fit,
  and every day SHALL still be plotted.
- **Match Score Distribution** SHALL be a bar chart of the user's scored jobs in five score
  bands: 0–19%, 20–39%, 40–59%, 60–79% and 80–100%. Every scored job SHALL fall in exactly
  one band. Jobs without a score SHALL NOT be counted in any band. When the user has
  unscored jobs, the card SHALL say how many are not shown, with "job" singular for one.
  Its subtitle SHALL read "All time".

Days with nothing SHALL be plotted as zero, never left out. A job or research dated after
today, or dated earlier than its chart's range, SHALL NOT be counted in that chart.

Chart colours SHALL come from the project's colour tokens. Each chart SHALL have a text
alternative that conveys its data to assistive technology, one category and its value at a
time. A chart whose data is all zero SHALL show an empty-state message in place of the
chart, never empty axes.

When the user's jobs cannot be read, each chart card SHALL keep its title and say that the
chart is unavailable, instead of showing the chart or its empty state. No chart SHALL
carry a "Sample data" caption.

#### Scenario: Three titled charts

- **WHEN** the dashboard renders
- **THEN** cards titled Company Research Activity, Jobs Found Over Time and Match Score
  Distribution are shown, with the subtitles "Last 7 days", "Last 30 days" and "All time"

#### Scenario: The charts show the user's own data

- **WHEN** a signed-in user with saved jobs opens the dashboard
- **THEN** every day's and every band's value equals the same figure counted directly from
  that user's saved jobs in the database

#### Scenario: Jobs are counted on the day they were first found

- **WHEN** a user's jobs were first found 3 on today, 2 on the day before, and 5 forty days
  ago
- **THEN** Jobs Found Over Time shows 30 days, with 3 on today, 2 on the day before, and 0
  on every other day

#### Scenario: Research is counted on the day it was saved

- **WHEN** a user researched one job today, researched another job twice (8 days ago and
  then yesterday), and researched two jobs at the same company 3 days ago
- **THEN** Company Research Activity shows 7 days with 1 today, 1 yesterday, 2 three days
  ago, and 0 on the rest

#### Scenario: The last day is today in UTC

- **WHEN** the page is rendered at 23:30 UTC and a job was found at 00:10 UTC the same day
- **THEN** that job is counted on the last day of Jobs Found Over Time

#### Scenario: Every scored job lands in a band

- **WHEN** a user has jobs scored 0, 19, 20, 59, 60, 79, 80 and 100
- **THEN** the bands read 2, 1, 1, 2 and 2, from 0–19% to 80–100%

#### Scenario: Unscored jobs are counted aside

- **WHEN** a user has six scored jobs and four unscored jobs
- **THEN** the bands add up to 6, and the card says that 4 unscored jobs are not shown

#### Scenario: One unscored job is singular

- **WHEN** a user has exactly one unscored job
- **THEN** the card says that 1 unscored job is not shown

#### Scenario: A chart's data is readable without the chart

- **WHEN** a screen-reader user reaches a chart
- **THEN** each category and its value are available as text

#### Scenario: An empty chart shows an empty state

- **WHEN** a chart's data has no non-zero value
- **THEN** its card shows an empty-state message instead of the chart

#### Scenario: A user with only unscored jobs

- **WHEN** every one of a user's jobs is unscored
- **THEN** Match Score Distribution shows its empty state and says how many unscored jobs
  are not shown

#### Scenario: A failed read is not shown as empty

- **WHEN** the user's jobs cannot be read
- **THEN** each chart card keeps its title and says the chart is unavailable, showing
  neither a chart nor an empty state, and Recent Activity still renders

#### Scenario: No sample data remains

- **WHEN** the dashboard renders in any state
- **THEN** no section carries a "Sample data" caption

#### Scenario: Thirty days fit at phone width

- **WHEN** the dashboard is viewed 375px wide
- **THEN** the Jobs Found Over Time axis labels do not overlap and the page does not
  scroll horizontally

### Requirement: The dashboard works at phone width

The dashboard SHALL be usable at a 375px-wide viewport without horizontal page scrolling.
The stat cards and the chart cards SHALL stack into a single column at that width.

#### Scenario: Phone width

- **WHEN** the dashboard is viewed 375px wide
- **THEN** every card is full width in one column and the page does not scroll
  horizontally
