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
  the background. The company sees only the last two. Told before the start, and
  no part of a score
- General interviews: one per field, taken from the profile and attached to
  the applications the candidate picks. Valid for six months, once a month
- Skill tests: a timed test per skill that counts for a year. The result is
  private unless the candidate shows a pass, which adds a little to the match
- Coding exercises in the browser, with example tests to run
- Two or three questions of a company answered on video or in writing before a
  date. Uploads go on after a lost connection, nothing analyses a video, it is
  deleted after 90 days, and the candidate can delete it earlier
- Picking a time for a talk with a person, in one's own time zone, with a
  calendar file and a reminder the day before
- Offers to read, accept or decline on a page, with a reminder before they run
  out and a page to print. An accepted offer stays with the company after the
  account is deleted, for ten years at most
- Work by the hour after the hire: enter time per day, submit the week, take it
  back, correct an approved one. Entered by hand; nothing measures or watches
- Invoices for approved weeks, and payouts where the site has a payment provider
- Yes or no to a place in a project before a date; when all places are taken a
  yes leads to a waiting list, and the page says so
- Personal links to adverts with a referral reward, with the number of people
  who applied through them and the state of the rewards. Applicants are told
  before sending what the sender will see, and can leave the referral out
- Suggestions for the profile from public GitHub repositories, with the evidence
  and without a claim about level or years; the access is ended after reading
- Suggestions from the ZIP file with one's own data that LinkedIn offers; only
  four files in it are opened and it is not stored
- Links on the profile, copied into applications; a GitHub account can be shown
  as confirmed, with the month
- "For you" can also show adverts that say the same in other words. It is off
  until a candidate agrees, because their skills and jobs go to an embedding
  model
- The application form says that the company may fetch an application into its
  own system. When an account is deleted, that system is told. Of applications
  from before, the API shows no personal data
- A practice interview: three questions by the same interviewer as in the real ones,
  with remarks after each answer. It is not stored, no company learns of it, and
  there are three a month unless the operator says otherwise
- How a scored interview was judged, topic by topic in words and with the quotes,
  once the company has decided or shows it earlier; and one request per interview
  that a person looks at it again
- Whoever comes from a company's own site is asked on the form if the company may
  know. Reading adverts leaves no cookie for that
- A bell at the top of every page shows what is new, and per kind of news there is a
  choice between an email at once, a daily summary in the morning and only the bell.
  Emails of these kinds have a link that turns their kind off
- Half as much time again or double for interviews, skill tests and coding exercises,
  once or for every time, and breaks. No company, model or score is told
- Whoever would rather talk to a person gets an answer from the company, and can take
  the wish back until then
- A company can say why it turned you down, by email and on the application
- The application form says that the company may have the name, the advert and the
  stage posted in a chat of its team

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
- Booking a talk with a person: times on offer that are booked only once,
  calendar files by email that follow every change
- Offers with pay, hours, dates and a text from the company's templates. The team
  writes them, owners send them; a changed offer replaces the one before. While
  an offer is open the applicant cannot be moved, except to rejected
- Engagements with contractors: a rate that can change from a day on, a weekly
  limit, first and last day, filled in from the accepted offer. Weekly
  timesheets to approve or send back; approved weeks are locked, and mistakes
  are put right by corrections
- Invoices from approved weeks, with credit notes, numbers without gaps and a
  page to print. Companies mark them as paid, or pay through Stripe Connect (off
  by default, never run against Stripe so far)
- Projects with several places: applicants and people from the talent pool who
  accepted a request are offered places in one step, with a list of who was left
  out and why; a waiting list whose order changes with a reason
- A referral reward per advert, who referred an applicant, and a list of rewards
  to confirm and to mark as paid. A referral changes no match and no order
- A page that says where hiring gets stuck: days per stage, who goes on, time to
  hire, interviews started and finished, by month and per advert, with a CSV.
  Applicants who still wait are part of the numbers
- A read-only API for adverts and applications, with tokens per company, and
  signed webhooks with a log, for connecting an HR system. Interviews, scores
  and notes stay on the site
- The talent pool search and the shortlist also find people whose work means the
  same, marked and after everybody else. Quotes search for exact words
- Open jobs on the company's own site: a script tag or a frame in a light and a dark
  version, and the same list as JSON. Changes show within a minute
- Letting a candidate read how their interview was judged before a decision, and
  answering requests to look again: next to the scorecard, with a date and two
  reminders. No model writes the answer
- Interview kits: what people ask in a talk, a form for each of them that is saved
  while they write and hidden from colleagues who have not sent theirs, and one page
  with all forms next to the scorecard
- Four roles in a team. Owners give them: a recruiter can do what members could before,
  a hiring manager sees only the adverts given to them, an interviewer only the
  applicants given to them. Members from before are recruiters now
- The bell for the team: new applications, finished interviews, answers and hours to
  approve. Everybody chooses for themselves how news arrives, and the daily summary
  leaves out applications that a colleague has already taken on
- New applications and finished interviews can be posted in a channel of Slack or
  Microsoft Teams, for all adverts or for one. An address that does not work any more
  is switched off, and the owners are told
- Rejecting an applicant has room for a reason from a short list and a text, both
  optional; without them the email is the one of before. With a language model there
  is a draft of the text from the advert and the notes you tick, which is never sent
  by itself
- Applicants who would rather talk to a person wait for an answer: times for a talk,
  "we are in touch", or the interview after all. The team is reminded once after three
  days
- Plans, when the site has them switched on: how many adverts can be open, how many
  interviews go out and how many searches are made in the talent pool. Nothing that
  runs is cut off, and a payment that fails has 14 days
- Changed: pages show the day an interview or an exercise began and ended instead of the
  time, and no minutes used. Under answers the team no longer sees how long a question
  was open or when the first text came: it would tell who had more time
- Changed: a video answer may take double the planned length, from everybody, and one
  file can have 120 MB
- Webhooks respect `Retry-After`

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
- A purpose "Matching by meaning" for a model for embeddings, with the size and
  the cost of the first run before it starts
- A page Money with balances, invoices that need somebody and a check of the
  ledger; a platform fee as a setting, 0 by default
- A page for background work with what has failed, to try it again
- The audit log says whether an admin acted as admin or for the board's own
  company, and can be filtered by it
- `practice` is a purpose of its own for choosing a model and seeing its costs;
  `PRACTICE_PER_MONTH` and `PRACTICE_BUDGET` limit it
- The bell, with the board's own adverts and problems with money. What an admin leaves
  out on "Our own company" is not at their bell either
- `BILLING_PROVIDER` switches plans on. The limits in `config/plans.ts` are examples to
  replace first

### Fixes

- The list of companies for admins showed 0 members for all of them
- A scorecard that found no language model kept its claim for a minute, and
  the try counted
- Two schedulers no longer send the same alert or reminder twice
- Withdrawing an application no longer overwrites a hire or a rejection that
  happens at the same moment
- Plain text emails show names like "O'Neill & Co" as they are
- Error pages for addresses that do not exist refuse to be shown in a frame, like
  all other pages
- The news about a new application or a finished interview is stored together with it,
  so a crash in that moment no longer loses it
- Applying and accepting an invitation at the same moment no longer block each other

### Other

- Emails, reading CVs and scoring interviews go through a queue in PostgreSQL.
  Emails survive a restart and are tried again. A new compose service `worker`
  runs `node ace background:work`; without it the web process does the work,
  unless `WORKER_IN_WEB=false`
- One language model gets one job at a time when it is local and three
  otherwise (`LLM_PARALLEL`)
- Requests to an address that a company typed in go to public addresses only
- Rate limits start fresh for every test
- The compose file builds its database from `docker/db`: `postgres:17-alpine` with
  pgvector. Existing volumes work as they are, and so do databases without
  pgvector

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
