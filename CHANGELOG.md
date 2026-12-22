# Changelog

All notable changes to this project. Dates are when a version was tagged
on my machine; there are no releases on a registry.

## Unreleased

### Candidates

- Skills, experience and education on the profile, copied into applications
- Suggestions for the profile read from the CV by a language model; nothing
  is saved without a tick
- Availability, minimum pay and work preferences; the minimum pay is private
  unless shared
- An optional identity check at Stripe or Persona
- A "For you" page with the adverts that fit best
- A talent pool, off until switched on: companies see no name or contact
  details until the candidate accepts a request
- Written interviews led by a language model, with consent first and a way to
  ask for a person instead

### Employers

- Interview topics per advert, a trial run, the transcript, and a suggested
  score per topic with quotes from the answers, which the team can correct
- Required skills and years per advert, a match score with its reasons, and
  applicants sorted by it
- Applicants filtered by start date and hours
- Search in the talent pool and requests to talk
- Drafts of adverts and remarks on them by a language model; an advert with
  gaps left in it cannot be published

### Admins

- Connections to language models (OpenAI-compatible or Anthropic), one per
  purpose, with a test button

### Other

- Rate limits start fresh for every test

## 0.3.0 (2026-10-30)

### Candidates

- A receipt by email after applying
- Similar adverts under each job description
- A hint on the apply page when the profile has no headline or phone

### Employers

- Download the applicants of an advert as CSV (contact details, stage,
  dates and the team rating; formulas are defused)
- Find applicants by name
- Send an invitation again with a fresh link
- An email when a candidate withdraws
- Hidden adverts are marked in the advert list and counted on the dashboard
- A link to the public company page from the team page

### Admins

- A read-only list of accounts with search and a role filter
- The number of open reports next to the moderation link

### Fixes

- A search of stop words only ("the") shows all adverts instead of none
- A new session id after a password change
- Members cannot report their own company's adverts
- Long titles wrap in job cards; tag pages are titled after the tag
- Long search names are cut in alert names and email subjects

### Other

- A skip link, visible focus outlines, flash messages announced to screen
  readers, print styles
- `X-Robots-Tag: noindex` on employer and admin pages
- CI runs the two test suites apart and checks that every migration rolls
  back

## 0.2.0 (2026-06-14)

### Security and privacy

- Rate limits on sign-in (per IP and address, with a 15 minute block), on
  reset and confirmation emails, on applying and on reports, kept in
  PostgreSQL
- Content security policy in production
- An audit log of what employers and admins do: adverts, applicant moves,
  notes and ratings (without their text), team changes and moderation. Each
  company sees its own activity, admins see everything with filters
- Account page with a password change
- Deleting an account. A candidate's applications stay as anonymous rows
  without name, contact details, CV, cover letter or answers, and their CV
  files are removed. The only owner of a company with members has to hand
  over first; the last member leaving closes the published adverts
- A privacy page that says what is stored and who sees it

### Employers

- Owners promote members or step down, members can leave; a company always
  keeps an owner
- An email three days before an advert ends
- Applicants in pages of 50, sortable by team rating
- Applicant counts on the advert list

### Other

- Error pages in the app layout that show nothing of the error itself
- More demo data: candidates with CVs, applications at every stage, notes,
  ratings, an alert, an open report and an anonymised application

## 0.1.0 (2026-04-19)

The first version I would let someone else try.

### Accounts

- Sign up as a candidate or an employer, sign in and out
- Email confirmation through a signed link; applying and publishing need a
  confirmed address
- Password reset by email with single-use tokens stored as hashes

### Employers

- Companies with owners and members; owners invite colleagues by email
- Adverts with a Markdown description (sanitised), location, remote policy,
  employment type, seniority, salary range and currency, tags and up to ten
  screening questions
- Drafts, publishing for 7 to 90 days, closing, putting back up, duplicating,
  a preview of the description
- Applicants per advert by stage, with notes, ratings per team member and the
  history of every move; emails to the candidate at interview, offer, hire
  and rejection
- A dashboard with counts per status and stage

### Candidates

- Job search with full-text search, filters for remote, type, seniority,
  location, tag and yearly salary, pages of 20
- Profile with a PDF CV (5 MB, checked by its first bytes, stored outside the
  web root, downloaded through signed links that expire after ten minutes)
- Applying with a cover letter and screening answers; the application keeps
  its own copy of the details and the CV
- Withdrawing an application, saved jobs, job alerts by email (daily or
  weekly) with an unsubscribe link

### Moderation

- Reports on adverts, a queue for admins, hiding adverts and suspending
  companies with a reason that the owners get by email

### Other

- Job pages with server-rendered meta tags and schema.org `JobPosting`,
  `sitemap.xml` and `robots.txt`
- Docker compose with PostgreSQL, mailpit, the app and a scheduler; demo
  data behind `SEED_DEMO`
