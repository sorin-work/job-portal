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
- Interview answers can be spoken: a speech model of your choice (a local
  Whisper works) writes them down and the candidate corrects the text.
  Recordings are deleted then, unless the candidate lets the team listen.
  Questions can be read aloud
- Under each answer stands how it was written: how long the question was open,
  when the first text came, how much was pasted and how often the page was in
  the background. Told before the start, the same for both sides, and no part
  of a score
- General interviews: one per field, taken from the profile and attached to
  the applications the candidate picks. Valid for six months, once a month
- Skill tests: a timed test per skill that counts for a year. The result is
  private unless the candidate shows a pass, which adds a little to the match
- Coding exercises in the browser, with example tests to run
- Two or three questions of a company answered on video or in writing before a
  date. Uploads go on after a lost connection, nothing analyses a video, it is
  deleted after 90 days, and the candidate can delete it earlier

### Employers

- Interview topics per advert, a trial run, the transcript, and a suggested
  score per topic with quotes from the answers, which the team can correct
- Required skills and years per advert, a match score with its reasons, and
  applicants sorted by it
- Applicants filtered by start date and hours
- Search in the talent pool and requests to talk
- A shortlist per advert with applicants and people from the talent pool, and
  invitations to apply or to take the interview. A yes makes the application,
  a no says "not interested"
- Coding exercises in JavaScript, TypeScript and Python with hidden tests. The
  code runs in an optional container without a network and without
  `--privileged`; it is off until `CODE_RUNNER` is set
- What the AI models cost, a monthly budget with an email at 80 percent, and a
  company can connect a model of its own. At the limit new interviews,
  scorecards and drafts wait, and running interviews finish
- Drafts of adverts and remarks on them by a language model; an advert with
  gaps left in it cannot be published

### Admins

- Connections to language models (OpenAI-compatible or Anthropic), one per
  purpose, with a test button and prices
- Costs by purpose, model and company, and budgets per company
- Adverts of the board itself: one house company, set up on `/admin/house`,
  whose adverts every admin works on in the employer area. An advert of it can
  name a client ("for a logistics company in Rotterdam")
- `node ace scores:check` and a page with its results: whether the scores of a
  model shift with a name, a second language or the order of answers, and how
  often teams corrected them
- Guides for general interviews and question banks for skill tests
- A page for background work with what has failed, to try it again
- The audit log says whether an admin acted as admin or for the board's own
  company, and can be filtered by it

### Fixes

- The list of companies for admins showed 0 members for all of them
- A scorecard that found no language model kept its claim for a minute, and
  the try counted
- Two schedulers no longer send the same alert or reminder twice

### Other

- Emails, reading CVs and scoring interviews go through a queue in PostgreSQL.
  Emails survive a restart and are tried again. A new compose service `worker`
  runs `node ace background:work`; without it the web process does the work,
  unless `WORKER_IN_WEB=false`
- One language model gets one job at a time when it is local and three
  otherwise (`LLM_PARALLEL`)
- Requests to an address that a company typed in go to public addresses only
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
