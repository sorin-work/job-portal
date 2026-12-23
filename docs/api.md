# HTTP routes

The web UI is Inertia: every page route
returns HTML on a full load and the page props as JSON when the request has
the `X-Inertia` header. Forms post to the routes below and get a redirect
back, with validation errors in the session (shown as the `errors` prop).

What outside programs use is a separate, read-only JSON API below `/api/v1`,
with tokens instead of a session. Its routes, and the pages for tokens and
webhooks, are in [public-api.md](public-api.md).

All routes are in `start/routes.ts` and `start/routes/`. Unsafe methods
(POST, PUT, DELETE) need the CSRF token: Inertia sends the `XSRF-TOKEN`
cookie back as the `X-XSRF-TOKEN` header by itself.

A handful of routes answer something other than a page:

| Route                           | Answers                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------- |
| `GET /healthz`                  | `{"ok":true}`, or 503 when the database is down                               |
| `GET /sitemap.xml`              | XML sitemap of open adverts and their companies                               |
| `GET /robots.txt`               | Crawl rules and the sitemap address                                           |
| `POST /employer/jobs/preview`   | `{"html": "..."}`: sanitised Markdown preview                                 |
| `POST /employer/jobs/draft`     | A draft from notes, see [advert-drafting.md](advert-drafting.md)              |
| `POST /employer/jobs/check`     | Remarks on an advert, likewise                                                |
| `GET /files/cv/:kind/:id`       | The PDF, with a valid signature and permission                                |
| `GET /files/media/:kind/:id`    | A recording or video, likewise; answers `Range`                               |
| `GET /embed/jobs.js`            | The script for a company's own site, see [embedded-jobs.md](embedded-jobs.md) |
| `GET /embed/:company/jobs.json` | A company's open adverts as JSON, for any site and without a token            |

`POST /webhooks/identity/:provider` is for the identity provider: it needs a
valid signature instead of a CSRF token and answers `{"received":true}`, or
400 without one. `POST /webhooks/signing/:provider` is the same for a signing
provider, see [offers.md](offers.md), and `POST /webhooks/payments/:provider` for
a payment provider, see [payments.md](payments.md).

## Public

| Method | Path                              | What                                                                                               |
| ------ | --------------------------------- | -------------------------------------------------------------------------------------------------- |
| GET    | `/`                               | Landing page                                                                                       |
| GET    | `/jobs`                           | Search; filters in the query string                                                                |
| GET    | `/jobs/:id-:slug`                 | Advert; a wrong slug redirects (301)                                                               |
| GET    | `/companies/:slug`                | Company and its open adverts                                                                       |
| GET    | `/invitations/:token`             | Accept an invitation to a company                                                                  |
| GET    | `/alerts/unsubscribe/:token`      | Confirm stopping an alert (POST stops)                                                             |
| GET    | `/jobs/:ref/r/:code`              | A referral link, see [referrals.md](referrals.md#routes-tables-and-tests); redirects to the advert |
| POST   | `/jobs/:ref/referral/forget`      | Forget the opened referral link                                                                    |
| GET    | `/embed/:id-:slug`                | A company's open adverts for a frame on its own site, `?theme=dark`; no session or cookie          |
| GET    | `/notifications/stop/:user/:kind` | From an email, signed: asks whether to stop a kind of news or the `summary` (POST stops)           |
| GET    | `/jobs/:ref/apply/from-site`      | "Apply now" after coming from the company's site; redirects to the form                            |

Search parameters: `q` (websearch syntax), `remote`, `type`, `seniority`
(comma separated), `location`, `tag` (slug), `salary_min` with `currency`
(yearly salaries only), `sort` (`relevance` or `newest`) and `page`.
Unknown values are dropped, not refused.

## Public API

| Method | Path                          | What                                                       |
| ------ | ----------------------------- | ---------------------------------------------------------- |
| GET    | `/api/v1/jobs`                | The company's adverts: `state`, `updated_since`, `cursor`  |
| GET    | `/api/v1/jobs/:id`            | One advert                                                 |
| GET    | `/api/v1/applications`        | Applications: `job_id`, `stage`, `updated_since`, `cursor` |
| GET    | `/api/v1/applications/:id`    | One application                                            |
| GET    | `/api/v1/applications/:id/cv` | A link to the CV for five minutes                          |
| GET    | `/api/v1/cv-files/:id`        | The CV behind that signed link                             |
| GET    | `/api/v1/openapi.json`        | The description for programs, without a token              |

All but the last two need `Authorization: Bearer`. See
[public-api.md](public-api.md#requests).

## Accounts

`/register`, `/login`, `/logout`, `/forgot-password`,
`/reset-password/:token`, `/verify-email`, `/verify-email/:id` (signed),
`/account` and `/account/password`. Sign-in and the email routes are rate
limited (see [architecture.md](architecture.md#rate-limits)).

For every account that is not an admin's, see [referrals.md](referrals.md):

| Method | Path                  | What                                                       |
| ------ | --------------------- | ---------------------------------------------------------- |
| GET    | `/referrals`          | Your referral links, how many applied, and the rewards     |
| POST   | `/jobs/:ref/referral` | Make your link to an advert with a reward; confirmed email |

For everybody who is signed in, see [notifications.md](notifications.md):

| Method | Path                      | What                                                    |
| ------ | ------------------------- | ------------------------------------------------------- |
| GET    | `/notifications`          | What is new, `?before=` for older ones                  |
| GET    | `/notifications/:id`      | Marks it as read and goes to what it is about           |
| POST   | `/notifications/read`     | Marks everything up to `upTo` as read                   |
| GET    | `/notifications/settings` | What one gets by email                                  |
| PUT    | `/notifications/settings` | `choices` per kind (`now`, `daily`, `here`), `timeZone` |

## Candidates

Need a candidate account. Applying also needs a confirmed email.

| Method | Path                                           | What                                                                                                |
| ------ | ---------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| GET    | `/profile`                                     | Profile and CV                                                                                      |
| PUT    | `/profile`                                     | Save the profile                                                                                    |
| PUT    | `/profile/preferences`                         | Save availability and work preferences                                                              |
| PUT    | `/profile/time`                                | `moreTime`: `none`, `half` or `double`, for every time, see [adjustments.md](adjustments.md)        |
| PUT    | `/profile/meaning`                             | `agreed`: matched by meaning or not, see [semantic-matching.md](semantic-matching.md)               |
| POST   | `/profile/cv`                                  | Upload a PDF (field `cv`, 5 MB)                                                                     |
| DELETE | `/profile/cv`                                  | Remove the CV                                                                                       |
| POST   | `/profile/skills`                              | Add: `name`, `level` 1 to 4, `years`                                                                |
| POST   | `/profile/experience`                          | Add: `title`, `company`, `startMonth` as `2021-03`, ...                                             |
| POST   | `/profile/education`                           | Add: `school`, `degree`, `field`, `startYear`, `endYear`                                            |
| POST   | `/profile/identity`                            | Start or continue an identity check at the provider                                                 |
| GET    | `/profile/identity/return`                     | Back from the provider; asks it for the result                                                      |
| POST   | `/profile/identity/refresh`                    | Ask for the result, compare the name again                                                          |
| GET    | `/profile/cv-import`                           | Fill in the profile from the CV: progress and suggestions                                           |
| POST   | `/profile/cv-import`                           | Start reading the CV; needs a confirmed email                                                       |
| PUT    | `/profile/cv-import`                           | Save: `id`, `basics`, `skills`, `experiences`, `educations`                                         |
| DELETE | `/profile/cv-import`                           | Throw the suggestions away                                                                          |
| GET    | `/profile/github`                              | Suggestions from GitHub: what is read, the wait, the review                                         |
| POST   | `/profile/github/connect`                      | Go to GitHub                                                                                        |
| GET    | `/profile/github/callback`                     | Back from GitHub: `code`, `state`                                                                   |
| PUT    | `/profile/github`                              | Save, as for the CV, and `links` (DELETE throws them away)                                          |
| GET    | `/profile/linkedin`                            | Suggestions from a LinkedIn file                                                                    |
| POST   | `/profile/linkedin`                            | Upload the ZIP (field `archive`, 15 MB)                                                             |
| PUT    | `/profile/linkedin`                            | Save (DELETE throws them away)                                                                      |
| DELETE | `/profile/links/:id`                           | Take a link off the profile                                                                         |
| GET    | `/jobs/:ref/apply`                             | Apply form                                                                                          |
| POST   | `/jobs/:ref/apply`                             | Send: `coverLetter`, `cv` or `useProfileCv`, `answers[q<id>]`                                       |
| GET    | `/applications`                                | Your applications                                                                                   |
| GET    | `/applications/:id`                            | One application and its progress                                                                    |
| POST   | `/applications/:id/general-interviews/:field`  | Attach a general interview (DELETE takes it off)                                                    |
| POST   | `/applications/:id/withdraw`                   | Withdraw                                                                                            |
| GET    | `/for-you`                                     | Open adverts that fit the profile best                                                              |
| GET    | `/saved`                                       | Saved adverts                                                                                       |
| POST   | `/jobs/:ref/save`                              | Save (DELETE to unsave)                                                                             |
| GET    | `/alerts`                                      | Job alerts                                                                                          |
| POST   | `/alerts`                                      | New alert: `query`, `frequency`                                                                     |
| PUT    | `/alerts/:id`                                  | Change `frequency`                                                                                  |
| DELETE | `/alerts/:id`                                  | Delete                                                                                              |
| GET    | `/interviews/:id`                              | Your interview: consent, open question or what you wrote                                            |
| POST   | `/interviews/:id/start`                        | Agree and start: `consent`, `terms`                                                                 |
| POST   | `/interviews/:id/answers`                      | Store an answer: `question` (its position), `body`, `signals`                                       |
| POST   | `/interviews/:id/next`                         | JSON: get the next question, may take minutes                                                       |
| POST   | `/interviews/:id/person`                       | "I would rather talk to a person"                                                                   |
| POST   | `/interviews/:id/take-back`                    | The interview after all, until they started it or the team has answered                             |
| GET    | `/interviews/:id/judgement`                    | How the interview was judged; 404 until it was shown or decided, see [look-again.md](look-again.md) |
| POST   | `/interviews/:id/look-again`                   | Ask a person to look again: `reason`, once per interview                                            |
| POST   | `/interviews/:id/recordings`                   | A spoken answer: form with `question`, `keep`, `audio`                                              |
| POST   | `/interviews/:id/recordings/:recordingId/text` | JSON: has it written down                                                                           |
| DELETE | `/interviews/:id/recordings/:recordingId`      | Delete it, a kept one included                                                                      |
| POST   | `/interviews/:id/speech`                       | The open `question` as sound                                                                        |
| GET    | `/profile/interviews`                          | General interviews: what there is and what you took                                                 |
| POST   | `/profile/interviews/:field`                   | Open one (DELETE deletes it, `/stop` ends it)                                                       |
| GET    | `/practice-interview`                          | A practice interview, see [practice-interviews.md](practice-interviews.md)                          |
| POST   | `/practice-interview`                          | JSON: `field`, `topic`. Starts one; needs a confirmed address                                       |
| POST   | `/practice-interview/answers`                  | JSON: `seal`, `answer`, `last`. Remarks and the next question; stores nothing of it                 |
| GET    | `/skill-tests`                                 | Skill tests, see [skill-tests.md](skill-tests.md#routes)                                            |
| POST   | `/skill-tests/attempts/:id/break`              | Starts a break; `/back` ends it                                                                     |
| GET    | `/exercises/:id`                               | A coding exercise, see [coding-exercises.md](coding-exercises.md)                                   |
| POST   | `/exercises/:id/break`                         | Starts a break, with the code so far; `/back` ends it                                               |
| GET    | `/video-answers/:id`                           | Questions on video or in writing, and your answers                                                  |
| POST   | `/video-answers/:id/agree`                     | `consent`, `terms`                                                                                  |
| POST   | `/video-answers/:id/written`                   | An answer in writing: `question`, `body`                                                            |
| POST   | `/video-answers/:id/uploads`                   | JSON: a video in parts, see [video-answers.md](video-answers.md)                                    |
| DELETE | `/video-answers/:id/answers/:answerId`         | Delete one, a video after sending too                                                               |
| POST   | `/video-answers/:id/send`                      | Hand everything to the team                                                                         |
| GET    | `/offers/:id`                                  | An offer you got                                                                                    |
| POST   | `/offers/:id/accept`                           | `agree`, `name`, `hash` of the offer on the screen; needs a confirmed address                       |
| POST   | `/offers/:id/decline`                          | `reason`, optional                                                                                  |
| GET    | `/offers/:id/print`                            | An accepted offer on paper                                                                          |
| GET    | `/offers/:id/record`                           | The exact offer as a JSON file                                                                      |
| POST   | `/offers/:id/sign`                             | To the signing provider, if the offer was sent with one (GET `/signed`: back)                       |
| GET    | `/project-places/:id`                          | The offer of a place in a project, see [projects.md](projects.md)                                   |
| POST   | `/project-places/:id/accept`                   | A yes: `stamp`. A place, or the waiting list                                                        |
| POST   | `/project-places/:id/decline`                  | A no                                                                                                |
| POST   | `/project-places/:id/leave`                    | Give up the place or the spot on the waiting list                                                   |

`PUT` and `DELETE` on `/profile/skills/:id`, `/profile/experience/:id` and
`/profile/education/:id` change and remove an entry. The fields are in
[structured-profile.md](structured-profile.md), the import is described in
[cv-import.md](cv-import.md).

The apply form can also send `preferences[...]`, see
[work-preferences.md](work-preferences.md), and `generalInterviews`, a list of
fields, see [general-interviews.md](general-interviews.md), `referral`, see
[referrals.md](referrals.md), and `fromSite`, see [embedded-jobs.md](embedded-jobs.md).

With `SIGNING_PROVIDER=mock` there is also `/signing/mock/:session`.

The identity routes answer 404 while no provider is set; with
`IDENTITY_PROVIDER=mock` there is also `/identity/mock/:session`. See
[identity.md](identity.md).

## Employers

Need an employer account with a company. Every route needs a right, listed in
`app/domain/employer_routes.ts`: 403 when a role does not include it, 404 when the
record is another company's or not given to them, see [team-roles.md](team-roles.md).
"Owners" below are rights that only this role has. JSON requests get
`{ "message": ... }`. Admins use the same
pages for the board's own company and are sent to `/admin/house` without one;
only that company's adverts take a `client`.

Applicants are listed newest first, or with `?sort=rating` or `?sort=match`.
What an advert asks of its tags is sent as `requirements`, a list of `tag`,
`required` and `minYears` (see [matching.md](matching.md)).

| Method | Path                                                       | What                                                                                                       |
| ------ | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| GET    | `/employer`                                                | Dashboard                                                                                                  |
| GET    | `/employer/jobs`                                           | Adverts, `?status=` to filter                                                                              |
| GET    | `/employer/jobs/new`                                       | New advert form                                                                                            |
| POST   | `/employer/jobs`                                           | Save a draft                                                                                               |
| GET    | `/employer/jobs/:id/edit`                                  | Edit form                                                                                                  |
| PUT    | `/employer/jobs/:id`                                       | Save changes                                                                                               |
| POST   | `/employer/jobs/:id/publish`                               | Also `close` and `reopen`                                                                                  |
| POST   | `/employer/jobs/:id/duplicate`                             | Copy as a draft                                                                                            |
| PUT    | `/employer/jobs/:id/hiring-managers`                       | `members` (ids of memberships): exactly these have the advert                                              |
| DELETE | `/employer/jobs/:id`                                       | Delete a draft                                                                                             |
| GET    | `/employer/jobs/:id/applicants`                            | `?stage=`, `?sort=`                                                                                        |
| POST   | `/employer/jobs/draft`                                     | Draft from `notes` (JSON)                                                                                  |
| POST   | `/employer/jobs/check`                                     | Remarks on `title`, `description`, `questions` (JSON)                                                      |
| GET    | `/employer/jobs/:id/interview`                             | Its guide (PUT to save)                                                                                    |
| GET    | `/employer/jobs/:id/interview/trial`                       | Trial run (POST: next step)                                                                                |
| GET    | `/employer/jobs/:id/exercise`                              | Its coding exercise (PUT to save), `/trial` to try it                                                      |
| GET    | `/employer/jobs/:id/shortlist`                             | Applicants and talent pool, `?show=`                                                                       |
| GET    | `/employer/jobs/:id/video-questions`                       | Two or three questions (PUT to save)                                                                       |
| GET    | `/employer/applications/:id`                               | One application                                                                                            |
| POST   | `/employer/applications/:id/status`                        | Move: `status`; with `rejected` also `reason`, `message` and `confirmed`, all optional                     |
| POST   | `/employer/applications/:id/rejection-draft`               | JSON: `notes` (1 to 10 ids), `reason`; a `text` or null, and `remarks`, see [rejections.md](rejections.md) |
| POST   | `/employer/applications/:id/person`                        | Answer "I would rather talk to a person": `answer`, `contacted` or `interview`                             |
| PUT    | `/employer/applications/:id/interviewers`                  | `members` (ids of memberships): exactly these have the applicant                                           |
| POST   | `/employer/applications/:id/notes`                         | Add a note: `body`                                                                                         |
| DELETE | `/employer/applications/:id/notes/:note`                   | Delete your note                                                                                           |
| POST   | `/employer/applications/:id/rating`                        | Your rating: `score` 1 to 5                                                                                |
| POST   | `/employer/applications/:id/interview`                     | Invite to the interview                                                                                    |
| POST   | `/employer/applications/:id/scorecard`                     | Score it: `replaces`, below                                                                                |
| POST   | `/employer/applications/:id/exercise`                      | Send the coding exercise (GET: what was handed in)                                                         |
| POST   | `/employer/applications/:id/video-questions`               | Ask them, or again when the time ran out                                                                   |
| POST   | `/employer/applications/:id/general-interviews/:interview` | Score one that is attached                                                                                 |
| GET    | `/employer/company`                                        | Profile and team                                                                                           |
| PUT    | `/employer/company`                                        | Save the profile (owners)                                                                                  |
| POST   | `/employer/company/invitations`                            | Invite: `email`, `role`                                                                                    |
| DELETE | `/employer/company/invitations/:id`                        | Withdraw an invitation                                                                                     |
| GET    | `/employer/company/members/:id`                            | A colleague's role and adverts (owners)                                                                    |
| PUT    | `/employer/company/members/:id/role`                       | `role`, and `adverts` for a hiring manager (owners)                                                        |
| DELETE | `/employer/company/members/:id`                            | Remove a member (owners)                                                                                   |
| POST   | `/employer/company/leave`                                  | Leave the company                                                                                          |
| GET    | `/employer/activity`                                       | The company's audit log                                                                                    |
| GET    | `/employer/usage`                                          | AI usage and budget (owners)                                                                               |
| PUT    | `/employer/usage/connection`                               | The company's own model (DELETE, POST `/test`)                                                             |
| GET    | `/employer/api`                                            | API tokens and webhooks (owners), see [public-api.md](public-api.md#routes)                                |
| GET    | `/employer/chat`                                           | Channels in Slack and Teams (owners), see [slack-and-teams.md](slack-and-teams.md#routes)                  |
| GET    | `/employer/hiring`                                         | Where hiring gets stuck, `?period=`, `?job=`                                                               |
| GET    | `/employer/hiring.csv`                                     | The same numbers as CSV                                                                                    |
| GET    | `/employer/embed`                                          | Code for the company's own site, a preview, and who came from there                                        |
| POST   | `/employer/applications/:id/scorecard/release`             | Let the candidate read how the interview was judged                                                        |
| POST   | `/employer/applications/:id/look-again`                    | Answer a request to look again: `answer`, `changed`, `read`                                                |
| GET    | `/employer/applications/:id/offer`                         | Write an offer (PUT to save the draft)                                                                     |
| GET    | `/employer/offers/:id`                                     | Preview of a draft, or what was sent (DELETE: the draft)                                                   |
| POST   | `/employer/offers/:id/send`                                | `hash` of the preview (owners)                                                                             |
| POST   | `/employer/offers/:id/withdraw`                            | Take an open offer back (owners)                                                                           |
| POST   | `/employer/offers/:id/call-off`                            | Note that an accepted one does not hold any more (owners)                                                  |
| GET    | `/employer/offers/:id/print`                               | An accepted offer on paper, `/record` for the exact file                                                   |
| GET    | `/employer/offer-templates`                                | Templates (POST, PUT and DELETE `/:id` for owners)                                                         |
| GET    | `/employer/projects`                                       | Projects with several places (POST to create)                                                              |
| GET    | `/employer/projects/:id`                                   | One project (PUT to save, DELETE while nobody was asked)                                                   |
| POST   | `/employer/projects/:id/copy`                              | A copy without the people                                                                                  |
| POST   | `/employer/projects/:id/close`                             | No more offers; `/reopen` takes it back                                                                    |
| GET    | `/employer/projects/:id/people`                            | Whom to offer a place: `stage`, `show=everybody`                                                           |
| GET    | `/employer/projects/:id/pool`                              | Nameless people from the talent pool                                                                       |
| POST   | `/employer/projects/:id/offers`                            | JSON: `applications`, `contacts`, `answerBy`, `startsOn`, `moreThanOpen`                                   |
| POST   | `/employer/projects/:id/next`                              | Offer to the next on the waiting list: `people`, `answerBy`, `startsOn`                                    |
| POST   | `/employer/projects/:id/take-out`                          | `people`, `reason`                                                                                         |
| POST   | `/employer/projects/:id/people/:personId/position`         | `position`, `reason`                                                                                       |
| GET    | `/employer/jobs/:id/referral`                              | The referral reward of an advert                                                                           |
| PUT    | `/employer/jobs/:id/referral`                              | Set it: `amount`, `currency`, `stayDays` (DELETE removes it)                                               |
| GET    | `/employer/referrals`                                      | Rewards for people who were hired through a link                                                           |
| POST   | `/employer/referrals/:id/answer`                           | `answer`: `stayed` or `left`                                                                               |
| POST   | `/employer/referrals/:id/paid`                             | Mark a due reward as paid                                                                                  |

The applicant list also takes `?q=` (name), `?start_by=` (a date) and
`?min_hours=`; see [work-preferences.md](work-preferences.md).

Scoring is queued by the request and done after it. `replaces` is the
`scoredAt` of the scorecard that a new one is wanted for; without it nothing
happens when there is one. `PUT .../scorecard/topics/:topic` corrects a score
with `score` (null is "not enough to say") and an optional `reason`, and
`DELETE` takes the correction back.

`POST /employer/applications/:id/status` is refused while an offer is open,
except for `rejected`, which withdraws the offer. After an accepted one only
`hired` is possible.

## Talks with a person

See [talks.md](talks.md).

| Method | Path                                | What                                                                      |
| ------ | ----------------------------------- | ------------------------------------------------------------------------- |
| GET    | `/talks/:id`                        | The candidate's page of a talk                                            |
| POST   | `/talks/:id/pick`                   | `slot`, `zone`, and `insteadOf` to move a booked talk                     |
| POST   | `/talks/:id/none-fits`              | `note`: asks for other times                                              |
| POST   | `/talks/:id/cancel`                 | `note`                                                                    |
| GET    | `/employer/applications/:id/talk`   | The team's page of a talk                                                 |
| POST   | `/employer/applications/:id/talk`   | `zone`, `times[]`, `minutes`, `placeKind`, `place`, `people[]`, `message` |
| PUT    | `/employer/talks/:id`               | `placeKind`, `place`, `people[]`, `message`                               |
| POST   | `/employer/talks/:id/times`         | `zone`, `times[]`, and `insteadOf` to give up the booked time             |
| DELETE | `/employer/talks/:id/times/:slotId` | Withdraws a time                                                          |
| POST   | `/employer/talks/:id/cancel`        | Cancels the talk                                                          |

## Interview kits for people

See [interview-kits.md](interview-kits.md). An applicant's forms are read only by those
who sent their own or gave up writing one.

| Route                                              | What                                                                                            |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /employer/jobs/:id/interview-kit`             | What people ask applicants of an advert about                                                   |
| `PUT /employer/jobs/:id/interview-kit`             | `topics[]` with `title`, `lookFor`, `questions[]`                                               |
| `GET /employer/applications/:id/form`              | One's own form about an applicant                                                               |
| `POST /employer/applications/:id/form`             | Begins it with a copy of the kit                                                                |
| `POST /employer/applications/:id/form/save`        | JSON: `base`, `version`, `tab`, `content`. 409 with `stored` when another page saved it as well |
| `POST /employer/applications/:id/form/send`        | JSON, the same. Sends it for good                                                               |
| `DELETE /employer/applications/:id/form`           | Deletes the draft                                                                               |
| `POST /employer/applications/:id/form/corrections` | `topic` (none is the recommendation), `value`, `reason`                                         |
| `GET /employer/applications/:id/forms`             | All sent forms next to the model's scorecard                                                    |
| `GET /employer/applications/:id/forms.csv`         | The sent forms as CSV                                                                           |
| `POST /employer/applications/:id/forms/reading`    | Reads the forms and gives up writing one                                                        |
| `DELETE /employer/applications/:id/forms/reading`  | Takes that back while no form was sent                                                          |

## Contractors

The first eight are for the contractor, who has a candidate account; engagements
of other people are a 404. See [contractors.md](contractors.md).

| Method | Path                                  | What                                                 |
| ------ | ------------------------------------- | ---------------------------------------------------- |
| GET    | `/work`                               | The engagements of the signed-in person              |
| GET    | `/work/:id`                           | One engagement and its weeks                         |
| PUT    | `/work/:id/time-zone`                 | Where the contractor is                              |
| GET    | `/work/:id/weeks/:monday`             | One week                                             |
| PUT    | `/work/:id/weeks/:monday`             | Save `days`; `submit` hands the week in              |
| POST   | `/work/:id/weeks/:monday/take-back`   | Take back what waits for approval                    |
| PUT    | `/work/:id/weeks/:monday/correction`  | Correct an approved week: `days`, `reason`, `submit` |
| DELETE | `/work/:id/weeks/:monday/correction`  | Discard a correction that is not submitted           |
| GET    | `/employer/work`                      | Weeks that wait, and who works for the company       |
| GET    | `/employer/work/new?application=`     | The form for a new engagement                        |
| POST   | `/employer/work`                      | Start an engagement with somebody who was hired      |
| GET    | `/employer/work/:id`                  | One engagement and its weeks                         |
| PUT    | `/employer/work/:id`                  | Title, weekly limit and last day                     |
| POST   | `/employer/work/:id/rates`            | Another rate from a day on                           |
| DELETE | `/employer/work/:id`                  | Remove one without any time in it                    |
| GET    | `/employer/work/weeks/:id`            | A submitted week                                     |
| POST   | `/employer/work/weeks/:id/approve`    | Approve the `version` that was shown                 |
| POST   | `/employer/work/weeks/:id/return`     | Send back with a `reason`                            |
| POST   | `/employer/work/weeks/:id/correction` | Ask for a correction of an approved week             |

## Invoices, payments and payouts

See [payments.md](payments.md). What needs a payment provider answers 404
without one.

| Method    | Path                                   | What                                                               |
| --------- | -------------------------------------- | ------------------------------------------------------------------ |
| GET       | `/employer/work/invoices`              | Approved weeks without an invoice, invoices, billing details       |
| POST      | `/employer/work/invoices`              | `engagementId`, `weeks[]` (timesheet ids the page showed)          |
| PUT       | `/employer/work/invoices/details`      | `details`; owners                                                  |
| GET       | `/employer/work/invoices/:id`          | One invoice or credit note, made for printing                      |
| POST      | `/employer/work/invoices/:id/pay`      | Leads to the provider's page; owners                               |
| GET       | `/employer/work/invoices/:id/return`   | Coming back from it: asks the provider, believes nothing           |
| POST      | `/employer/work/invoices/:id/outside`  | Paid outside the site; `DELETE` takes it back; owners              |
| POST      | `/employer/work/invoices/:id/credit`   | `reason`: credit note over the whole sum; owners                   |
| GET       | `/work/invoices`, `/work/invoices/:id` | The same for the contractor, with the payouts                      |
| POST      | `/work/invoices`                       | `engagementId`, `weeks[]`                                          |
| PUT       | `/work/invoices/details`               | `details`                                                          |
| POST      | `/work/payouts/setup`                  | `country`: makes an account at the provider and leads there        |
| GET       | `/work/payouts/open`                   | `page=setup` or `dashboard`: a fresh link to the provider          |
| GET       | `/work/payouts/return`                 | Coming back from it                                                |
| GET       | `/admin/money`                         | Balances, the check of the ledger, invoices that need somebody     |
| POST      | `/admin/money/invoices/:id/release`    | It is sorted out                                                   |
| POST      | `/admin/money/payouts/:id/retry`       | Sends a refused payout again                                       |
| POST      | `/webhooks/payments/:provider`         | Signed events of the provider; no session, no CSRF token           |
| GET, POST | `/payments/mock/:kind/:id`             | The pages of the test provider; only with `PAYMENTS_PROVIDER=mock` |

## Talent pool

The first eight need a candidate account, the others an employer account with
a company and a confirmed email. See [talent-pool.md](talent-pool.md).

| Method | Path                            | What                                         |
| ------ | ------------------------------- | -------------------------------------------- |
| GET    | `/profile/visibility`           | Switch, preview, hidden companies            |
| PUT    | `/profile/visibility`           | Save: `country`, `showEmployers`             |
| POST   | `/profile/visibility/on`        | Switch on: `confirm` (`off` switches off)    |
| PUT    | `/profile/visibility/companies` | Hide from a company or not: `name`, `hidden` |
| GET    | `/contact-requests`             | Companies that would like to talk or invite  |
| GET    | `/contact-requests/:id`         | One request                                  |
| POST   | `/contact-requests/:id/accept`  | Yes: `phone` and `cv`; more for invitations  |
| POST   | `/contact-requests/:id/decline` | No                                           |
| GET    | `/employer/talent`              | Search, needs an open advert                 |
| GET    | `/employer/talent/:id`          | One profile, `?job=` to invite to an advert  |
| POST   | `/employer/talent/:id/requests` | Ask or invite: `jobId`, `message`, `kind`    |
| GET    | `/employer/contact-requests`    | Requests and their answers                   |

`kind` is `talk` (the default), `apply` or `interview`. An invitation to apply
is accepted with the fields of the apply form: `answers`, `coverLetter` and
`preferences`. See [talent-invitations.md](talent-invitations.md).

The search takes `q`, `skills` (comma separated, all of them), `years` (with
each skill), `country` (two letters) and `page`.

## Plans

Only there when `BILLING_PROVIDER` is set. See [plans.md](plans.md).

| Route                              | What                                                               |
| ---------------------------------- | ------------------------------------------------------------------ |
| `GET /employer/billing`            | Owners: the plan, what is used and the other plans                 |
| `POST /employer/billing/checkout`  | Owners: `plan`; goes to the provider's page to pay on              |
| `POST /employer/billing/portal`    | Owners: goes to the provider's page to change the plan or the card |
| `POST /webhooks/billing/:provider` | Events of the provider, signed                                     |

## Admins

| Method | Path                                | What                                                                     |
| ------ | ----------------------------------- | ------------------------------------------------------------------------ |
| GET    | `/admin/reports`                    | Reports by advert, `?status=`                                            |
| POST   | `/admin/reports/:jobId/dismiss`     | Dismiss the open reports                                                 |
| POST   | `/admin/jobs/:id/hide`              | Hide: `reason` (POST unhide shows)                                       |
| GET    | `/admin/companies`                  | Companies, `?q=` to search                                               |
| POST   | `/admin/companies/:id/suspend`      | Suspend: `reason`                                                        |
| POST   | `/admin/companies/:id/restore`      | Lift the suspension                                                      |
| GET    | `/admin/audit`                      | Audit log, `?hat=moderation` or `hiring`                                 |
| GET    | `/admin/llm`                        | Language models and their purposes                                       |
| POST   | `/admin/llm/connections`            | Add a model (PUT, DELETE on `/:id`)                                      |
| POST   | `/admin/llm/connections/:id/test`   | Say hello; `env` for the `LLM_*` one                                     |
| PUT    | `/admin/llm/assignments`            | A connection id or `env` by purpose                                      |
| POST   | `/admin/llm/vectors`                | Compute vectors, see [semantic-matching.md](semantic-matching.md#routes) |
| DELETE | `/admin/llm/vectors`                | Delete them all; `/building` stops a run                                 |
| GET    | `/admin/usage`                      | Costs of the site's models, budgets                                      |
| PUT    | `/admin/usage/budget`               | The budget companies have by default                                     |
| PUT    | `/admin/usage/companies/:id/budget` | The budget of one company                                                |
| GET    | `/admin/score-checks`               | Checks of the scoring model, `?page=`                                    |
| GET    | `/admin/interviews`                 | Guides of the general interviews                                         |
| PUT    | `/admin/interviews/:field`          | Save a new version of one                                                |
| GET    | `/admin/skill-tests`                | Question banks, see [skill-tests.md](skill-tests.md#routes)              |
| GET    | `/admin/background`                 | What waits, runs and has failed                                          |
| POST   | `/admin/background/retry`           | Try all failed work again, or `/:id/retry`                               |
| GET    | `/admin/house`                      | The board's own company, or its form                                     |
| POST   | `/admin/house`                      | Set it up, once                                                          |
| PUT    | `/admin/house/mail`                 | `topics`: the mail this admin gets                                       |

Non-admins get a 404 for every admin route.
