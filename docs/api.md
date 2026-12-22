# HTTP routes

There is no separate JSON API. The web UI is Inertia: every page route
returns HTML on a full load and the page props as JSON when the request has
the `X-Inertia` header. Forms post to the routes below and get a redirect
back, with validation errors in the session (shown as the `errors` prop).

All routes are in `start/routes.ts` and `start/routes/`. Unsafe methods
(POST, PUT, DELETE) need the CSRF token: Inertia sends the `XSRF-TOKEN`
cookie back as the `X-XSRF-TOKEN` header by itself.

A handful of routes answer something other than a page:

| Route                         | Answers                                                          |
| ----------------------------- | ---------------------------------------------------------------- |
| `GET /healthz`                | `{"ok":true}`, or 503 when the database is down                  |
| `GET /sitemap.xml`            | XML sitemap of open adverts and their companies                  |
| `GET /robots.txt`             | Crawl rules and the sitemap address                              |
| `POST /employer/jobs/preview` | `{"html": "..."}`: sanitised Markdown preview                    |
| `POST /employer/jobs/draft`   | A draft from notes, see [advert-drafting.md](advert-drafting.md) |
| `POST /employer/jobs/check`   | Remarks on an advert, likewise                                   |
| `GET /files/cv/:kind/:id`     | The PDF, with a valid signature and permission                   |
| `GET /files/media/:kind/:id`  | A recording or video, likewise; answers `Range`                  |

`POST /webhooks/identity/:provider` is for the identity provider: it needs a
valid signature instead of a CSRF token and answers `{"received":true}`, or
400 without one.

## Public

| Method | Path                         | What                                   |
| ------ | ---------------------------- | -------------------------------------- |
| GET    | `/`                          | Landing page                           |
| GET    | `/jobs`                      | Search; filters in the query string    |
| GET    | `/jobs/:id-:slug`            | Advert; a wrong slug redirects (301)   |
| GET    | `/companies/:slug`           | Company and its open adverts           |
| GET    | `/invitations/:token`        | Accept an invitation to a company      |
| GET    | `/alerts/unsubscribe/:token` | Confirm stopping an alert (POST stops) |

Search parameters: `q` (websearch syntax), `remote`, `type`, `seniority`
(comma separated), `location`, `tag` (slug), `salary_min` with `currency`
(yearly salaries only), `sort` (`relevance` or `newest`) and `page`.
Unknown values are dropped, not refused.

## Accounts

`/register`, `/login`, `/logout`, `/forgot-password`,
`/reset-password/:token`, `/verify-email`, `/verify-email/:id` (signed),
`/account` and `/account/password`. Sign-in and the email routes are rate
limited (see [architecture.md](architecture.md#rate-limits)).

## Candidates

Need a candidate account. Applying also needs a confirmed email.

| Method | Path                                           | What                                                              |
| ------ | ---------------------------------------------- | ----------------------------------------------------------------- |
| GET    | `/profile`                                     | Profile and CV                                                    |
| PUT    | `/profile`                                     | Save the profile                                                  |
| PUT    | `/profile/preferences`                         | Save availability and work preferences                            |
| POST   | `/profile/cv`                                  | Upload a PDF (field `cv`, 5 MB)                                   |
| DELETE | `/profile/cv`                                  | Remove the CV                                                     |
| POST   | `/profile/skills`                              | Add: `name`, `level` 1 to 4, `years`                              |
| POST   | `/profile/experience`                          | Add: `title`, `company`, `startMonth` as `2021-03`, ...           |
| POST   | `/profile/education`                           | Add: `school`, `degree`, `field`, `startYear`, `endYear`          |
| POST   | `/profile/identity`                            | Start or continue an identity check at the provider               |
| GET    | `/profile/identity/return`                     | Back from the provider; asks it for the result                    |
| POST   | `/profile/identity/refresh`                    | Ask for the result, compare the name again                        |
| GET    | `/profile/cv-import`                           | Fill in the profile from the CV: progress and suggestions         |
| POST   | `/profile/cv-import`                           | Start reading the CV; needs a confirmed email                     |
| PUT    | `/profile/cv-import`                           | Save: `id`, `basics`, `skills`, `experiences`, `educations`       |
| DELETE | `/profile/cv-import`                           | Throw the suggestions away                                        |
| GET    | `/jobs/:ref/apply`                             | Apply form                                                        |
| POST   | `/jobs/:ref/apply`                             | Send: `coverLetter`, `cv` or `useProfileCv`, `answers[q<id>]`     |
| GET    | `/applications`                                | Your applications                                                 |
| GET    | `/applications/:id`                            | One application and its progress                                  |
| POST   | `/applications/:id/general-interviews/:field`  | Attach a general interview (DELETE takes it off)                  |
| POST   | `/applications/:id/withdraw`                   | Withdraw                                                          |
| GET    | `/for-you`                                     | Open adverts that fit the profile best                            |
| GET    | `/saved`                                       | Saved adverts                                                     |
| POST   | `/jobs/:ref/save`                              | Save (DELETE to unsave)                                           |
| GET    | `/alerts`                                      | Job alerts                                                        |
| POST   | `/alerts`                                      | New alert: `query`, `frequency`                                   |
| PUT    | `/alerts/:id`                                  | Change `frequency`                                                |
| DELETE | `/alerts/:id`                                  | Delete                                                            |
| GET    | `/interviews/:id`                              | Your interview: consent, open question or what you wrote          |
| POST   | `/interviews/:id/start`                        | Agree and start: `consent`, `terms`                               |
| POST   | `/interviews/:id/answers`                      | Store an answer: `question` (its position), `body`, `signals`     |
| POST   | `/interviews/:id/next`                         | JSON: get the next question, may take minutes                     |
| POST   | `/interviews/:id/person`                       | "I would rather talk to a person"                                 |
| POST   | `/interviews/:id/recordings`                   | A spoken answer: form with `question`, `keep`, `audio`            |
| POST   | `/interviews/:id/recordings/:recordingId/text` | JSON: has it written down                                         |
| DELETE | `/interviews/:id/recordings/:recordingId`      | Delete it, a kept one included                                    |
| POST   | `/interviews/:id/speech`                       | The open `question` as sound                                      |
| GET    | `/profile/interviews`                          | General interviews: what there is and what you took               |
| POST   | `/profile/interviews/:field`                   | Open one (DELETE deletes it, `/stop` ends it)                     |
| GET    | `/skill-tests`                                 | Skill tests, see [skill-tests.md](skill-tests.md#routes)          |
| GET    | `/exercises/:id`                               | A coding exercise, see [coding-exercises.md](coding-exercises.md) |
| GET    | `/video-answers/:id`                           | Questions on video or in writing, and your answers                |
| POST   | `/video-answers/:id/agree`                     | `consent`, `terms`                                                |
| POST   | `/video-answers/:id/written`                   | An answer in writing: `question`, `body`                          |
| POST   | `/video-answers/:id/uploads`                   | JSON: a video in parts, see [video-answers.md](video-answers.md)  |
| DELETE | `/video-answers/:id/answers/:answerId`         | Delete one, a video after sending too                             |
| POST   | `/video-answers/:id/send`                      | Hand everything to the team                                       |

`PUT` and `DELETE` on `/profile/skills/:id`, `/profile/experience/:id` and
`/profile/education/:id` change and remove an entry. The fields are in
[structured-profile.md](structured-profile.md), the import is described in
[cv-import.md](cv-import.md).

The apply form can also send `preferences[...]`, see
[work-preferences.md](work-preferences.md), and `generalInterviews`, a list of
fields, see [general-interviews.md](general-interviews.md).

The identity routes answer 404 while no provider is set; with
`IDENTITY_PROVIDER=mock` there is also `/identity/mock/:session`. See
[identity.md](identity.md).

## Employers

Need an employer account with a company. Every record is looked up through
the member's company; another company's ids answer 404. Admins use the same
pages for the board's own company and are sent to `/admin/house` without one;
only that company's adverts take a `client`.

Applicants are listed newest first, or with `?sort=rating` or `?sort=match`.
What an advert asks of its tags is sent as `requirements`, a list of `tag`,
`required` and `minYears` (see [matching.md](matching.md)).

| Method | Path                                                       | What                                                  |
| ------ | ---------------------------------------------------------- | ----------------------------------------------------- |
| GET    | `/employer`                                                | Dashboard                                             |
| GET    | `/employer/jobs`                                           | Adverts, `?status=` to filter                         |
| GET    | `/employer/jobs/new`                                       | New advert form                                       |
| POST   | `/employer/jobs`                                           | Save a draft                                          |
| GET    | `/employer/jobs/:id/edit`                                  | Edit form                                             |
| PUT    | `/employer/jobs/:id`                                       | Save changes                                          |
| POST   | `/employer/jobs/:id/publish`                               | Also `close` and `reopen`                             |
| POST   | `/employer/jobs/:id/duplicate`                             | Copy as a draft                                       |
| DELETE | `/employer/jobs/:id`                                       | Delete a draft                                        |
| GET    | `/employer/jobs/:id/applicants`                            | `?stage=`, `?sort=`                                   |
| POST   | `/employer/jobs/draft`                                     | Draft from `notes` (JSON)                             |
| POST   | `/employer/jobs/check`                                     | Remarks on `title`, `description`, `questions` (JSON) |
| GET    | `/employer/jobs/:id/interview`                             | Its guide (PUT to save)                               |
| GET    | `/employer/jobs/:id/interview/trial`                       | Trial run (POST: next step)                           |
| GET    | `/employer/jobs/:id/exercise`                              | Its coding exercise (PUT to save), `/trial` to try it |
| GET    | `/employer/jobs/:id/shortlist`                             | Applicants and talent pool, `?show=`                  |
| GET    | `/employer/jobs/:id/video-questions`                       | Two or three questions (PUT to save)                  |
| GET    | `/employer/applications/:id`                               | One application                                       |
| POST   | `/employer/applications/:id/status`                        | Move: `status`                                        |
| POST   | `/employer/applications/:id/notes`                         | Add a note: `body`                                    |
| DELETE | `/employer/applications/:id/notes/:note`                   | Delete your note                                      |
| POST   | `/employer/applications/:id/rating`                        | Your rating: `score` 1 to 5                           |
| POST   | `/employer/applications/:id/interview`                     | Invite to the interview                               |
| POST   | `/employer/applications/:id/scorecard`                     | Score it: `replaces`, below                           |
| POST   | `/employer/applications/:id/exercise`                      | Send the coding exercise (GET: what was handed in)    |
| POST   | `/employer/applications/:id/video-questions`               | Ask them, or again when the time ran out              |
| POST   | `/employer/applications/:id/general-interviews/:interview` | Score one that is attached                            |
| GET    | `/employer/company`                                        | Profile and team                                      |
| PUT    | `/employer/company`                                        | Save the profile (owners)                             |
| POST   | `/employer/company/invitations`                            | Invite: `email`, `role`                               |
| DELETE | `/employer/company/invitations/:id`                        | Withdraw an invitation                                |
| PUT    | `/employer/company/members/:id/role`                       | Change a role (owners)                                |
| DELETE | `/employer/company/members/:id`                            | Remove a member (owners)                              |
| POST   | `/employer/company/leave`                                  | Leave the company                                     |
| GET    | `/employer/activity`                                       | The company's audit log                               |
| GET    | `/employer/usage`                                          | AI usage and budget (owners)                          |
| PUT    | `/employer/usage/connection`                               | The company's own model (DELETE, POST `/test`)        |

The applicant list also takes `?q=` (name), `?start_by=` (a date) and
`?min_hours=`; see [work-preferences.md](work-preferences.md).

Scoring is queued by the request and done after it. `replaces` is the
`scoredAt` of the scorecard that a new one is wanted for; without it nothing
happens when there is one. `PUT .../scorecard/topics/:topic` corrects a score
with `score` (null is "not enough to say") and an optional `reason`, and
`DELETE` takes the correction back.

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

## Admins

| Method | Path                                | What                                                        |
| ------ | ----------------------------------- | ----------------------------------------------------------- |
| GET    | `/admin/reports`                    | Reports by advert, `?status=`                               |
| POST   | `/admin/reports/:jobId/dismiss`     | Dismiss the open reports                                    |
| POST   | `/admin/jobs/:id/hide`              | Hide: `reason` (POST unhide shows)                          |
| GET    | `/admin/companies`                  | Companies, `?q=` to search                                  |
| POST   | `/admin/companies/:id/suspend`      | Suspend: `reason`                                           |
| POST   | `/admin/companies/:id/restore`      | Lift the suspension                                         |
| GET    | `/admin/audit`                      | Audit log, `?hat=moderation` or `hiring`                    |
| GET    | `/admin/llm`                        | Language models and their purposes                          |
| POST   | `/admin/llm/connections`            | Add a model (PUT, DELETE on `/:id`)                         |
| POST   | `/admin/llm/connections/:id/test`   | Say hello; `env` for the `LLM_*` one                        |
| PUT    | `/admin/llm/assignments`            | A connection id or `env` by purpose                         |
| GET    | `/admin/usage`                      | Costs of the site's models, budgets                         |
| PUT    | `/admin/usage/budget`               | The budget companies have by default                        |
| PUT    | `/admin/usage/companies/:id/budget` | The budget of one company                                   |
| GET    | `/admin/score-checks`               | Checks of the scoring model, `?page=`                       |
| GET    | `/admin/interviews`                 | Guides of the general interviews                            |
| PUT    | `/admin/interviews/:field`          | Save a new version of one                                   |
| GET    | `/admin/skill-tests`                | Question banks, see [skill-tests.md](skill-tests.md#routes) |
| GET    | `/admin/background`                 | What waits, runs and has failed                             |
| POST   | `/admin/background/retry`           | Try all failed work again, or `/:id/retry`                  |
| GET    | `/admin/house`                      | The board's own company, or its form                        |
| POST   | `/admin/house`                      | Set it up, once                                             |
| PUT    | `/admin/house/mail`                 | `topics`: the mail this admin gets                          |

Non-admins get a 404 for every admin route.
