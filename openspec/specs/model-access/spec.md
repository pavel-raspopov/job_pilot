# Model Access Specification

## Purpose

How the server reaches the AI model provider behind job scoring, resume extraction,
resume generation and company research: with a server-only credential, only through
providers that do not collect the personal data sent to them, and with any provider
failure turned into the feature's own error rather than a crash.

## Requirements

### Requirement: Model calls are made only by the server

The system SHALL make every model call from the server, authorised by a credential that is
read on the server only. The credential SHALL NOT appear in any client bundle, log line,
response body, user-facing message, or committed file, and the browser SHALL NOT contact
the model provider directly.

#### Scenario: The browser never talks to the model provider

- **WHEN** a signed-in user scores jobs, extracts or generates a resume, or researches a
  company
- **THEN** the browser sends its request to the application's own server only
- **AND** no request from the browser carries the model credential

#### Scenario: The credential stays out of logs and responses

- **WHEN** a model call succeeds or fails and the outcome is logged or returned
- **THEN** neither the log line nor the response contains the credential

### Requirement: A missing model credential refuses AI work without charge

When the model credential is not configured, the system SHALL NOT consume any of the
user's AI allowance for resume extraction, resume generation or company research, and
SHALL make no model call. Each feature SHALL fall back as it already does when its model
call fails:
- extraction and research SHALL be refused as unavailable;
- generation SHALL still produce the resume from the profile's stored text, unrewritten.

Job search SHALL treat the missing credential as a scoring failure: the discovered jobs
are still saved without scores, as job discovery already requires. Pages and actions that
make no model call SHALL continue to work normally.

#### Scenario: Extraction and research are refused without charge

- **WHEN** the model credential is not configured and a user requests resume extraction
  or company research
- **THEN** the user receives that feature's existing service-unavailable message
- **AND** no allowance is consumed and no model call is made

#### Scenario: Generation falls back to the stored text without charge

- **WHEN** the model credential is not configured and a user generates a resume
- **THEN** the resume is produced from the profile's stored text, unrewritten
- **AND** no allowance is consumed and no model call is made

#### Scenario: Job search still saves the jobs it found

- **WHEN** the model credential is not configured and a user runs a job search that finds
  new listings
- **THEN** the new listings are saved without scores and the search reports success

#### Scenario: Unrelated pages keep working

- **WHEN** the model credential is not configured
- **THEN** sign-in, the job list, job details and the profile page load and save normally

### Requirement: Personal data goes only to providers that do not collect it

Every model call carries the user's profile, resume or job data. The system SHALL restrict
every model call to providers that neither store nor train on the data sent to them. When
no such provider can serve a call, the call SHALL fail. The system SHALL NOT retry it
through an unrestricted provider.

#### Scenario: Every call is restricted

- **WHEN** any model call is made
- **THEN** the request tells the provider to route it only to providers that do not
  collect data

#### Scenario: No eligible provider fails the call

- **WHEN** no provider that meets the restriction can serve a call
- **THEN** the call fails and the feature reports its existing failure
- **AND** no unrestricted provider receives the data

### Requirement: Provider failures are reported, not thrown

The system SHALL treat every unsuccessful model call as a failure of that call. This
covers a rejected credential, exhausted credit, rate limiting, a timeout, an unreachable
provider, and a response that reports success but carries an error or no answer. Each
feature SHALL then apply its existing failure handling. A rate-limited call SHALL remain
recognisable as rate limited, so that features that already wait and retry on rate
limiting keep doing so. Logs SHALL record the outcome's status and the provider's error
code, but not the prompt, the model's answer, or the credential.

#### Scenario: A rejected credential is a service error

- **WHEN** the provider rejects the credential, or reports that the account has no credit
- **THEN** the feature reports its existing service-unavailable message and nothing is
  saved from that call

#### Scenario: A rate-limited call can be retried

- **WHEN** the provider answers that the call is rate limited
- **THEN** the failure is identified as rate limiting to the calling feature

#### Scenario: An error inside a successful response is still a failure

- **WHEN** the provider answers with success but the body carries an error or no answer
- **THEN** the call is treated as failed, not as an empty answer

#### Scenario: A slow provider is cut off

- **WHEN** the provider has not answered within the calling feature's time limit
- **THEN** the call fails as timed out, within that limit
