# Architecture

One AdonisJS 6 application serves both the HTML and the data. Pages are
React components rendered by Inertia.js: the first request gets an HTML
page with the page's props embedded, later navigation fetches the props as
JSON and swaps the component. There is no separate API for the web UI; the
read-only API for a company's own systems is in [public-api.md](public-api.md).

```
browser ── HTTP ──> AdonisJS (routes, middleware, controllers)
                       │   Lucid models ──> PostgreSQL
                       │   mail ──> SMTP (mailpit in development)
                       └── Inertia ──> React pages in inertia/pages
```

## Where code lives

| Path                      | What                                                  |
| ------------------------- | ----------------------------------------------------- |
| `start/routes.ts`         | Every route by area; newer features in `start/routes` |
| `app/controllers`         | Thin controllers: validate, load, authorise, render   |
| `app/domain`              | Pure functions without framework imports, unit tested |
| `app/services`            | Code that needs the database or the framework         |
| `app/models`              | Lucid models                                          |
| `app/services/background` | The queue, its worker and the kinds of jobs           |
| `app/validators`          | VineJS schemas                                        |
| `providers`               | Starts a worker in the web process                    |
| `app/middleware`          | Auth, email verification, employer area               |
| `inertia/pages`           | One React component per page                          |
| `resources/views`         | The HTML shell and the email templates (Edge)         |

The React pages import labels and small helpers from `app/domain` through
the `@domain` alias, so the browser and the server use the same lists.

## Requests in the employer area

`EmployerMiddleware` finds the company the signed-in user works for (`seatOf`
in `app/services/company_people.ts`) and puts it and the role on the context.
For an admin that is the board's own company, see
[house-adverts.md](house-adverts.md). Who the people of a company are, and where
a mail to them goes, is answered by `peopleOf` and `mailAddressesOf` in the same
file and nowhere else.

What somebody may do is asked for as a right and never as the name of a role:
`app/domain/team_rights.ts` has the rights of each role, and
`app/domain/employer_routes.ts` the right each route needs, which the middleware asks
for. Controllers look records up with `findAdvert` and `findApplication` or narrow a
query with `onlyAdverts` and `onlyApplicants` from `app/services/team_scope.ts`, so a
record of another company, or one that was not given to them, is not found (404)
rather than refused. See [team-roles.md](team-roles.md).

## SEO

Job and company pages get their title, description, canonical link and
robots tag rendered into the HTML by the Edge layout, from the `meta` view
prop the controllers pass to `inertia.render`. Open adverts also carry
schema.org `JobPosting` data. `/sitemap.xml` lists open adverts and their
companies. The React app itself is rendered in the browser.

## Applications

A candidate applies from `/jobs/<ref>/apply`. The application keeps a copy
of what the employer receives: name, email, phone, headline, skills,
experience, education and links as they were, the cover letter, the screening
answers, the work preferences and its own copy of the CV file. Editing the profile
later changes none of it.
A yes to an invitation from the talent pool makes the same application; both go
through `insertApplication` in `app/services/application_service.ts`.

General interviews are the exception to the copy. An application names a field,
and the team reads the latest finished one (`shownOn` in
`app/services/general_interview_service.ts`), see
[general-interviews.md](general-interviews.md).

The stages and the moves between them are in `app/domain/pipeline.ts`.
`moveApplication` in `app/services/pipeline_service.ts` locks the row,
checks the move, writes the history entry and queues the candidate email for
interviews, offers and decisions, all in one transaction. Candidates see their own history without
the internal "reviewing" step, and never see notes or ratings.

Whatever hangs on an application follows its moves in the same transaction:
`offerBeforeMove` can refuse a move, and `closeTalk`, `placesAfterMove`,
`referralAfterMove` and `recordApplicationEvent` come after it. Everything that
moves, withdraws or deletes takes the locks in the same order: the user, the
applications, the projects by id, the places in them.

What a company says with a rejection is the optional last argument of
`moveApplication`; `recordRejection` stores it next to the step in the history. See
[rejections.md](rejections.md).

Every change of an offer takes the lock of the application's row first. See
[offers.md](offers.md).

Who referred an applicant is noted by `creditReferral` in the transaction of the
form (`app/services/referral_service.ts`). No score, list or prompt reads it, see
[referrals.md](referrals.md).

## Talks

Times are typed in a named zone and stored as moments (`app/domain/local_time.ts`).
The database decides who gets an hour, with an exclusion constraint on
`talk_people`. The calendar files are written by `app/domain/calendar_file.ts`. See
[talks.md](talks.md).

## Interview kits

People fill in forms about their talks with an applicant. `readForms` in
`app/services/interview_form_service.ts` is the only way to the forms of others, and
gives them to nobody who could still write one. See
[interview-kits.md](interview-kits.md).

## Contractors and money

`changeEngagement` in `app/services/engagement_service.ts` is the only way to
change an engagement or its weeks: it locks the application and the engagement. An
approval names the version it is about, and nothing changes an approved week. See
[contractors.md](contractors.md).

Invoices, payments and payouts are entered twice in a ledger that is only added to;
the database refuses changes to what is issued. What a payment provider sends is a
reason to ask it, not something to believe. See [payments.md](payments.md).

## Plans

`allowance(companyId, what)` in `app/services/billing/allowance.ts` is the one place that
says whether a company may open another advert, send another interview or search the pool
again. Nothing else looks at plans. Whoever stores something asks in its transaction, before
anything else is locked. See [plans.md](plans.md).

## Where hiring gets stuck

`app/services/hiring_service.ts` fetches histories in a few queries, and
`app/domain/hiring_report.ts` and `app/domain/waiting_times.ts` work out the rest
without a database. It never reads who made a move. See
[hiring-analytics.md](hiring-analytics.md).

## Files

CVs are stored under `STORAGE_PATH` (`./storage` by default, a volume in
Docker) with names the app makes up. The only way to read one is
`/files/cv/<kind>/<id>`, which needs a signed link that is valid for ten
minutes and a signed-in user who may see the file: the candidate, or a
member of the company the application or the shared contact went to.

Recordings of spoken answers are kept next to them and played through
`/files/media/<kind>/<id>`, signed for an hour. Videos arrive in parts of 1 MB and
are played the same way; the content security policy has `media-src 'self' blob:`
so that a candidate can look at a recording before it is sent.

## Rate limits

`start/limiter.ts` and `start/limits` define the limits, backed by the `rate_limits` table
(`LIMITER_STORE=database`; the tests use memory):

| What                                        | Limit                       | Key          |
| ------------------------------------------- | --------------------------- | ------------ |
| Sign in                                     | 10 in 15 minutes, then 15 m | IP and email |
| Reset and resend emails                     | 5 an hour                   | IP           |
| Applying                                    | 20 a day                    | account      |
| Reporting an advert                         | 10 an hour                  | account      |
| Identity check, start                       | 5 a day                     | account      |
| Identity check, result                      | 30 an hour                  | account      |
| Drafts and checks by AI                     | 20 an hour                  | company      |
| Interview questions                         | 60 requests in 10 minutes   | account      |
| Trial runs                                  | 100 questions an hour       | account      |
| Reading a CV                                | 10 a day                    | account      |
| Opening talent profiles                     | 200 a day                   | company      |
| Scoring an interview                        | 30 an hour                  | account      |
| Recording an answer                         | 60 an hour                  | account      |
| Writing it down                             | 90 an hour                  | account      |
| Reading aloud                               | 60 an hour                  | account      |
| Running code                                | 30 in 5 minutes             | account      |
| Saving code                                 | 120 in 10 minutes           | account      |
| Starting a skill test                       | 30 a day                    | account      |
| Answers of a skill test                     | 600 in 10 minutes           | account      |
| Starting a practice interview               | 10 a day                    | account      |
| Answers of a practice                       | 30 an hour                  | account      |
| Testing an own AI model                     | 20 an hour                  | company      |
| Sending a video                             | 40 an hour                  | account      |
| Parts of videos                             | 1,500 an hour               | account      |
| Connecting GitHub                           | 10 an hour                  | account      |
| Uploading LinkedIn data                     | 20 an hour                  | account      |
| Picking a time for a talk                   | 30 an hour                  | account      |
| Offering times                              | 120 an hour                 | account      |
| Saving a form about a talk                  | 600 in 10 minutes           | account      |
| Sending, withdrawing, calling off an offer  | 40 an hour                  | account      |
| Going to a signing provider                 | 30 an hour                  | account      |
| Saving hours                                | 120 in 10 minutes           | account      |
| Changing engagements                        | 60 an hour                  | account      |
| Making, crediting, marking an invoice       | 60 an hour                  | account      |
| Going to and from the payment provider      | 60 an hour                  | account      |
| Offers of places                            | 30 an hour                  | company      |
| Searching by meaning                        | 300 an hour                 | company      |
| Public API                                  | 120 a minute                | token        |
| Webhooks sent by hand                       | 60 an hour                  | company      |
| Tests to Slack and Teams                    | 20 an hour                  | company      |
| Drafts of what to tell a rejected applicant | 30 an hour                  | company      |
| Choosing a plan, opening the portal         | 30 an hour                  | company      |
| Links in emails that turn a kind off        | 60 an hour                  | IP           |

When searching by meaning is used up the search goes by words. Inertia form posts
that hit a limit go back to the form with the message;
other requests get a plain 429 with `Retry-After`.

## Security

- **CSRF**: shield checks a token on every POST, PUT and DELETE. Inertia
  sends it from the `XSRF-TOKEN` cookie; the small `postJson` helper does
  the same. The exceptions are `/webhooks/identity/:provider`,
  `/webhooks/signing/:provider`, `/webhooks/payments/:provider` and
  `/webhooks/billing/:provider`, which check the
  provider's signature over the raw body instead. Routes below `/api` have no
  session, no cookie and no CSRF token (`app/middleware/not_on_api.ts`), and only
  read.
- **Cookies**: the session cookie is `HttpOnly`, `SameSite=Lax` and
  `Secure` in production (`COOKIE_SECURE=false` only for plain http such as
  the local compose setup). The signed cookie `job-portal-referral` remembers opened
  referral links for 30 days; the server stores nothing about them.
- **Headers**: a content security policy in production (scripts from the
  site itself with a nonce, no frames, forms only to the site), HSTS,
  `X-Frame-Options: DENY`, `nosniff`, and `X-Robots-Tag: noindex` on the
  employer and admin areas. The policy is on in tests too.
- **Frames**: no page can be framed except `GET /embed/:company`, the open adverts
  for a company's own site. Below `/embed` there is no session, no cookie and nobody
  signed in. `app/services/framing.ts` sets the headers there and on error pages,
  where shield does not run, and a test asks every GET route. See
  [embedded-jobs.md](embedded-jobs.md).
- **Authorisation**: candidates, employers and admins each have their own
  middleware. Employer controllers find every record through the company and the role of
  the person, so ids of another company, or of an advert or applicant that was not given
  to them, are a 404. A route without a line in `app/domain/employer_routes.ts` is
  refused to everybody. Admin routes answer
  404 to everyone else. Admins reach the employer area only for the board's own
  company.
- **Markdown**: descriptions are rendered and sanitised on save; the page
  shows the stored HTML only.
- **Uploads**: PDF only, 5 MB, checked by the first bytes, stored under
  names the app makes up, served as attachments behind signed links. They
  are parsed only in a process of its own with limits on time and memory, see
  [cv-import.md](cv-import.md). `/profile/linkedin` takes a ZIP, which is read in
  memory and never stored, only through `readFromZip` in
  `app/services/zip_reader.ts`: named files only, with the limit inside zlib.
- **OAuth with GitHub**: `state` and PKCE verifier are in the session of the
  person who started, with their id; no scope; the token is never stored and the
  authorisation is deleted after reading. See
  [profile-sources.md](profile-sources.md).
- **API tokens and webhooks**: tokens are stored as a hash and compared in
  constant time; one in a query string is refused; CORS is closed. The API
  shows an allow-list of fields, and a test fails for a new column until
  somebody decides about it. Webhooks carry ids, are signed and go through
  `safeFetch`. See [public-api.md](public-api.md#how-it-works-inside).
  Addresses of channels in Slack and Teams are secrets: encrypted, never shown
  again, and only hosts of the two services are taken. Names go into fields that
  the services do not parse. See [slack-and-teams.md](slack-and-teams.md).
- **Addresses from strangers**: requests to an address a company typed in go
  through `safeFetch` in `app/services/safe_fetch.ts`: https, public addresses
  only, checked after the lookup and connected to as checked, no redirects,
  bounded.
- **Code of applicants**: `codeRunner()` in
  `app/services/code_runner/registry.ts` is the only way to run somebody's
  code. It talks to a container of its own without a network, never runs
  anything in the app, and gets inputs but no expected outputs. Without a runner
  coding exercises are hidden. See [coding-exercises.md](coding-exercises.md).

## Language models

`completeText` and `completeJson` in `app/services/llm` are the only way to
ask a model. Which one answers is set per purpose on `/admin/llm`; features
check `llmAvailable(purpose)` and hide themselves without one. `transcribe` and
`speak` in `app/services/llm/audio.ts` are the same for sound. `embedTexts` in
`app/services/llm/embeddings.ts` turns texts into vectors for
[matching by meaning](semantic-matching.md); it takes the connection instead of
finding it, because vectors of two models cannot be compared. The rules for
prompts, errors and tests are in [llm.md](llm.md).

Calls for a company pass `{ companyId }`, which finds its own model and counts
towards its budget, see [llm-usage.md](llm-usage.md). Whether scores depend on
names, language or order is checked with invented interviews by
`node ace scores:check`, see [score-checks.md](score-checks.md).

## Background work

Emails, reading CVs and GitHub accounts, scoring, vectors, messages to webhooks,
and asking and paying through a payment provider are rows in `background_jobs`,
added in the transaction they belong to and done by a worker. See
[background-jobs.md](background-jobs.md).

## Notifications

What goes out by email is at the bell as well. `sortOut` in
`app/services/notification_service.ts` decides for each receiver, when the worker sends an
email, between at once, the daily summary and only the bell; `MAIL_KINDS` in
`app/domain/mail_kinds.ts` says what can be chosen. An item has ids, and its line is the
subject of the email as it would be written now. A new application and the end of an
interview reach a company through `tellCompany` in `app/services/company_news.ts`, in the
transaction of the event, and from there its channel in Slack or Teams. See
[notifications.md](notifications.md) and [slack-and-teams.md](slack-and-teams.md).

## How much time somebody has

`timeFor()` in `app/domain/adjustments.ts` is the only place that knows it. Everything with
a clock asks it at the start and keeps the answer. Pages for a company show days and no
durations, see [adjustments.md](adjustments.md).

## Interviews

The turn logic is pure and in `app/domain/interview.ts`; the model only
writes questions and says whether an answer was vague. An answer is stored in
one request and the next question asked for in another, without a lock or a
transaction while the model works. See [interviews.md](interviews.md), and
[scorecards.md](scorecards.md) for what a model may suggest about the answers.
[look-again.md](look-again.md) says what a candidate reads of a scorecard and how a
person looks again.

`app/services/interview_subject.ts` is the one place that tells the interview of
an application and a general interview apart. How an answer was written is noted
by the browser (`app/domain/answer_recording.ts`), checked and put into words in
`app/domain/interview_signals.ts` and kept in a table of its own that no prompt,
score or list reads.
Practice interviews are in no table. The page keeps the conversation and sends it back
sealed with `APP_KEY`; see [practice-interviews.md](practice-interviews.md).

## Skill tests

The server draws the questions, keeps the clock and counts; the browser never
gets the right answers. `shownTests` in `app/services/skill_test_service.ts` is
the only way a result leaves the candidate's own pages. See
[skill-tests.md](skill-tests.md).

## Audit log

`audit(ctx, action, ...)` in `app/services/audit.ts` adds a row to
`audit_logs` for employer and admin actions. The actions are listed in
`app/domain/audit.ts`. Rows hold ids and short labels; note text, cover
letters and CVs never go in, and neither does what a candidate answers to an offer:
that is on the offer, because the log keeps addresses after an account is deleted. A failed write is logged and does not undo the
action. Actions done as an admin start with `admin.`; anything else an admin does
is work for the board's own company. Companies read their own rows on `/employer/activity`, admins all
rows on `/admin/audit`.

## Deleting an account

`deleteAccount` in `app/services/account_deletion.ts` runs in one
transaction and removes CV files after it commits. See
[data-model.md](data-model.md#deleting-an-account) for what is kept.
