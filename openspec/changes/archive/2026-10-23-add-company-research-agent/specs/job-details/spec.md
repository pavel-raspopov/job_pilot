## ADDED Requirements

### Requirement: Company research on the details page

The page SHALL show a Company Research card. When the job has no dossier, the card SHALL
show an empty state saying no research exists yet, and a Research Company button that
starts research for this job.

While research runs, the button SHALL be disabled and SHALL say research is in progress,
the card SHALL tell the user it can take up to about two minutes, and that status SHALL be
announced to assistive technology. A second press while research runs SHALL NOT start a
second run.

When research completes, the card SHALL show the dossier without a page reload. When the
job already has a dossier, the page SHALL show it on load, say how long ago the research
was done, and offer to research again.

The dossier SHALL show, in order: the company overview, the tech stack as tags, the
culture, why this role exists, the candidate's edge (visually emphasised as the section
specific to them), the gaps to address, smart questions, interview prep, and the sources.
A section with nothing in it SHALL say nothing was stated rather than disappear. When the
job was posted by a recruiter, the card SHALL say before the dossier that the employer is
not disclosed. When no website was read, the card SHALL say the dossier was written from
the job posting and the user's profile.

Each source SHALL be a link that opens in a new browsing context which cannot reach back
into the page, and SHALL be rendered only for an `http` or `https` address.

When research fails or is refused, the card SHALL show the reason in plain words, keep any
earlier dossier visible, and let the user try again. A refusal for exceeding the allowance
SHALL say when the user may try again. All colours SHALL come from the design tokens.

#### Scenario: A job without research offers to research it

- **WHEN** the details page of a job with no dossier is shown
- **THEN** the card says no research exists yet and shows a Research Company button

#### Scenario: Research in progress cannot be started twice

- **WHEN** the user presses Research Company and presses it again while research runs
- **THEN** only one research run is started
- **AND** the button is disabled and the in-progress status is announced

#### Scenario: A completed run shows the dossier in place

- **WHEN** research completes
- **THEN** the card shows the dossier's sections without a page reload

#### Scenario: A saved dossier is shown on load with its age

- **WHEN** the details page of a job researched two hours ago is opened
- **THEN** the dossier is shown, it says the research was done two hours ago, and an action
  to research again is offered

#### Scenario: A recruiter's posting carries a notice

- **WHEN** the dossier shown was for a job posted by a recruiter
- **THEN** the card says the employer is not disclosed, ahead of the dossier

#### Scenario: A dossier without a website says so

- **WHEN** the dossier shown has no sources
- **THEN** the card says it was written from the job posting and the user's profile

#### Scenario: An empty section says so

- **WHEN** the dossier's tech stack is empty
- **THEN** the tech stack section says no technologies were stated, rather than being
  hidden

#### Scenario: An unsafe source renders no link

- **WHEN** a source address does not use the `http` or `https` scheme
- **THEN** no link is rendered for it

#### Scenario: A refusal over the allowance says when to retry

- **WHEN** research is refused because the user's allowance is used up
- **THEN** the card says when they may try again, and any earlier dossier stays visible

## REMOVED Requirements

### Requirement: The company research card before research exists

**Reason**: Its card was an empty state with no action by design until research existed, and its scenario "contains no button and no instruction to click one" now contradicts the product. OpenSpec cannot drop a single scenario from a modified requirement, so the requirement is replaced as a whole.

**Migration**: Replaced by "Company research on the details page", which keeps the empty state saying no research exists yet and adds the Research Company button, its in-progress and failure states, and the dossier's presentation.
