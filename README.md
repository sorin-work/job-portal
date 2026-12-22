# job-portal

A job board. Employers post job adverts and work through the applicants
with their team; candidates search the adverts, apply with a CV and follow
their applications. With a language model of your choice connected, it also
holds written interviews, suggests scores with quotes, fills in profiles from
CVs and drafts adverts; it never decides about anyone. Admins look after reports and can hide adverts or
suspend companies.

I built it as a complete, working example of a small hiring product: real
accounts and email, file uploads, search, a pipeline and the dull parts
(moderation, rate limits, an audit log, deleting your data) that a real one
needs. What it does not do yet, and what I would add next, is in
[ROADMAP.md](ROADMAP.md).

## Features

- **Accounts**: candidates, employer members and admins; email confirmation
  and password reset by email; a password change and account deletion on
  the account page
- **Companies**: owners and members, invitations by email (sent again with
  a fresh link if needed), role changes, leaving; a public company page
- **Adverts**: Markdown description (sanitised, with a preview), location
  and remote policy, salary range and currency, employment type, seniority,
  tags, up to ten screening questions; drafts, publishing for 7 to 90 days,
  closing, expiry, putting back up, duplicating; a reminder three days
  before the end
- **Search**: PostgreSQL full-text search with ranking, filters for remote,
  type, seniority, location, tag and yearly salary, pages of 20; job pages
  with server-rendered meta tags and schema.org `JobPosting`, a sitemap,
  similar adverts
- **Candidates**: a private profile with a PDF CV (5 MB, checked by its
  first bytes, stored outside the web root, downloaded through signed links
  that expire after ten minutes), applying with a cover letter and answers,
  a receipt by email, following and withdrawing applications, saved jobs,
  job alerts by email (daily or weekly) with an unsubscribe link
- **Applicants**: stages new, reviewing, interview, offer, hired, rejected,
  with the history of every move; notes and a rating per team member;
  emails to the candidate at interview, offer, hire and rejection; search
  by name, sorting by rating, CSV download
- **Any language model**: connect OpenAI-compatible servers (hosted ones, or
  Ollama and the like on your own machine) or Anthropic on `/admin/llm`, one
  per purpose if you like; without one, the features that need it are hidden
- **Interviews**: a written interview led by the model on the topics the
  employer chose, with follow-ups, a time limit, consent before it starts and
  "I would rather talk to a person"; afterwards a suggested score per topic
  with quotes checked against the answers, which the team can correct; under
  each answer stands how it was written, as facts and never as a verdict
- **Spoken answers**: a speech model of your choice writes them down and the
  candidate corrects the text; questions can be read aloud
- **One interview for many employers**: a general interview per field, shown
  only where the candidate attaches it
- **Skill tests**: a timed multiple-choice test per skill that counts for a
  year; only the candidate sees the result and decides whether companies see a
  pass; admins manage the questions or import them from a file
- **Coding exercises**: applicants write and run code in the browser, in a
  sandbox without a network; the team reads the code, the test results and
  every run
- **Video answers**: two or three questions answered on video or in writing,
  watched when it suits the team, with no analysis of any kind
- **Checking the scores for bias**: a command has the scoring model score
  invented interviews with other names, grammar and order and compares that
  with how much it varies by itself
- **AI usage**: what the models cost by purpose, model and company, a monthly
  budget per company, and a company can connect a model of its own
- **Profiles**: skills, experience and education, filled in from the CV if
  the candidate wants, with every suggestion ticked or not before it is
  saved; availability, minimum pay (private unless shared) and preferences
- **Identity checks**: optional, at Stripe Identity, Persona or a provider you add; no
  document or photo is stored here
- **Matching**: how well the skills and years on a profile fit what an advert
  asks for, worked out without a model and shown with its reasons; a sorted
  applicant list and a "For you" page
- **Talent pool**: candidates who switch it on can be found by companies with
  an open advert, without a name or contact details until they say yes
- **Shortlist and invitations**: applicants and people from the talent pool
  side by side for each advert, and an invitation to apply or to take the
  interview that becomes an application with one yes
- **Drafting adverts**: a draft from a few notes and remarks on a finished
  text; gaps the model left open have to be filled in before publishing
- **Employer dashboard**: adverts per status, applicants per stage, the
  busiest adverts, adverts ending soon
- **Adverts of your own**: whoever runs the board sets up one company of its
  own, and its admins post adverts and work on the applicants in the employer
  area, also for a client who has no account
- **Background work**: emails, CV reading and scoring wait in a PostgreSQL
  table, survive restarts, are tried again and never flood a local model
- **Moderation**: anyone signed in can report an advert; admins work
  through the reports, hide adverts and suspend companies with a reason the
  owners get by email, and see a list of accounts
- **Security and privacy**: CSRF protection, secure cookies, a content
  security policy, rate limits on sign-in, emails, applying and reports, an
  audit log of employer and admin actions, a company only ever sees its own
  applicants; a deleted candidate's applications are anonymised

The full list by version is in [CHANGELOG.md](CHANGELOG.md).

## Stack

| Part     | Tech                                                    |
| -------- | ------------------------------------------------------- |
| Server   | AdonisJS 6 (TypeScript), Lucid ORM, VineJS, Edge emails |
| Database | PostgreSQL 17                                           |
| Web UI   | Inertia.js with React 19, Tailwind CSS 4                |
| Tests    | Japa: unit tests and functional tests against Postgres  |
| Tooling  | ESLint, Prettier, GitHub Actions, Docker                |

## Quick start

```bash
docker compose up --build
```

This starts the compose project `job-portal`: PostgreSQL, mailpit, the app,
a worker and a scheduler. Open http://localhost:4432. Every email the app sends
lands in mailpit at http://localhost:8032. All ports are bound to
127.0.0.1.

### Demo accounts

On the first start the database is migrated and filled with five
companies, fifteen adverts, candidates with CVs and applications at every
stage. Every demo account uses the password `demo-password`.

| Email                   | Role                                    | Try                                                        |
| ----------------------- | --------------------------------------- | ---------------------------------------------------------- |
| `demo@example.com`      | Employer, owner of _Harbour Analytics_  | Dashboard, applicants of the backend advert, notes, CSV    |
| `recruiter@example.com` | Employer, member of _Harbour Analytics_ | The same company as a member: ratings, no team management  |
| `employer@example.com`  | Employer, owner of _Tidewater Health_   | Another company: none of Harbour's applicants are visible  |
| `candidate@example.com` | Candidate                               | Applications in three stages, an invitation under Requests |
| `admin@example.com`     | Admin                                   | An open report, accounts, log, "Our adverts" for a client  |

`docker compose down -v` removes the data; the next start seeds it again.

Nothing here needs a language model or a Stripe account to start. To try the
features that use a model, connect one on `/admin/llm` (as
`admin@example.com`), or run the dev server with `LLM_KIND=fake LLM_MODEL=fake`
for canned answers. `IDENTITY_PROVIDER=mock` does the same for identity checks.
Both are for development only.

## Configuration

Read from the environment (and `.env` in development):

| Variable                    | Default                     | Purpose                                                      |
| --------------------------- | --------------------------- | ------------------------------------------------------------ |
| `APP_KEY`                   | (required)                  | Signs cookies and links; `node ace generate:key` makes one   |
| `APP_URL`                   | `http://HOST:PORT`          | Used for links in emails, canonical links and the sitemap    |
| `HOST`, `PORT`              | `localhost`, `3333`         | Where the server listens                                     |
| `DB_HOST` ... `DB_DATABASE` | see `.env.example`          | PostgreSQL connection                                        |
| `SESSION_DRIVER`            | `cookie`                    | `memory` in tests                                            |
| `COOKIE_SECURE`             | `true` in production        | Set `false` when serving over plain http                     |
| `SMTP_HOST`, `SMTP_PORT`    | `127.0.0.1`, `1025`         | Outgoing mail; `SMTP_USERNAME` and `SMTP_PASSWORD` if needed |
| `MAIL_FROM`                 | `jobs@example.com`          | Sender address                                               |
| `STORAGE_PATH`              | `./storage`                 | Where CV files are kept, outside `public/`                   |
| `LIMITER_STORE`             | `database`                  | Rate limit counters; `memory` in tests                       |
| `LLM_MODEL` and `LLM_*`     | (none)                      | A language model, see [docs/llm.md](docs/llm.md)             |
| `WORKER_IN_WEB`             | `true` (`false` in compose) | Whether the web process does the background work             |
| `CODE_RUNNER`               | (none)                      | `sandbox` for coding exercises; unset hides them             |
| `IDENTITY_PROVIDER`         | (none)                      | `stripe`, `persona` or `mock`; unset hides identity checks   |
| `SEED_DEMO`                 | `false` (`true` in compose) | Docker only: seed the demo data on start                     |
| `RUN_MIGRATIONS`            | `true`                      | Docker only: run migrations on start                         |

`STRIPE_SECRET_KEY`, `STRIPE_IDENTITY_WEBHOOK_SECRET`, `PERSONA_*` and
`IDENTITY_MOCK_IN_PRODUCTION` belong to identity checks and are explained
in [docs/identity.md](docs/identity.md), `LLM_PARALLEL` in
[docs/background-jobs.md](docs/background-jobs.md), `LLM_INPUT_PRICE` and
`LLM_OUTPUT_PRICE` in [docs/llm-usage.md](docs/llm-usage.md) and
`CODE_RUNNER_SOCKET` in [docs/coding-exercises.md](docs/coding-exercises.md).

## Development

You need Node 22 and the database from the compose file. The `db`
container also creates the `job_portal_test` database for the tests.

```bash
docker compose up -d db mailpit
cp .env.example .env
node ace generate:key
npm install
npm run db:migrate
node ace db:seed        # optional: the demo data
npm run dev             # http://localhost:3333
```

The dev server sends mail to `127.0.0.1:1025`; mailpit's SMTP port is not
published, so either run the whole stack in Docker to see emails or point
`SMTP_HOST` at another server.

Periodic work (expiring adverts, reminders, job alerts, scoring interviews)
runs in `node ace scheduler:work`; `jobs:expire`, `alerts:send` and
`identity:refresh` can also be run one at a time. Emails, CV reading and
scoring are done by the web process, or by `node ace background:work` with
`WORKER_IN_WEB=false`. See [docs/operations.md](docs/operations.md).

## Testing

```bash
npm run lint
npm run typecheck        # server and client code
npm test                 # both suites
npm run test:unit        # pure functions in app/domain, no database
npm run test:functional  # HTTP requests against job_portal_test
npm run build
```

Functional tests start the HTTP server and run every test in a transaction
that is rolled back, so they can run against a database with other data.
Mail is faked in the tests that send it. CI (`.github/workflows/ci.yml`)
runs lint, formatting, typecheck, both suites, a rollback of every
migration, the build and a Docker build.

## Project layout

```
app/
  controllers/   thin controllers by area: candidate/, employer/, admin/, auth/
  domain/        pure functions shared with the React pages (@domain alias)
  mails/         email classes; templates in resources/views/emails
  middleware/    auth, verified, candidate, employer, admin, noindex
  models/        Lucid models
  presenters/    what the pages receive
  services/      code that needs the database, mail or files
  validators/    VineJS schemas
commands/        scheduler:work, background:work, scores:check and single tasks
docker/          the start script and the runner for coding exercises
database/        migrations, the demo seeder and its data
inertia/         React pages, layout and components
resources/views/ the HTML shell and email templates
start/           routes, middleware, rate limits, env
tests/           unit/ and functional/ suites, fixtures
docs/            architecture, routes, data model, operations
```

## Documentation

- [docs/architecture.md](docs/architecture.md): how a request flows, where
  code lives, applications, files, rate limits, security, audit log
- [docs/api.md](docs/api.md): every route
- [docs/data-model.md](docs/data-model.md): tables and what deleting an
  account does to them
- [docs/work-preferences.md](docs/work-preferences.md): availability, minimum
  pay and who sees it
- [docs/identity.md](docs/identity.md): identity checks, setting up Stripe,
  adding a provider
- [docs/operations.md](docs/operations.md): services, scheduler, files,
  email, backups, demo data
- [docs/llm.md](docs/llm.md): connecting a language model, and using it from
  the code
- [docs/interviews.md](docs/interviews.md) and
  [docs/scorecards.md](docs/scorecards.md): interviews by a model, and the
  scores it suggests
- [docs/interview-signals.md](docs/interview-signals.md): what is noted about
  how an answer was written, and how to read it
- [docs/spoken-interviews.md](docs/spoken-interviews.md): recordings, speech
  models and what is kept
- [docs/video-answers.md](docs/video-answers.md): questions answered on video or
  in writing, uploads and when videos go
- [docs/general-interviews.md](docs/general-interviews.md): one interview for
  many employers
- [docs/score-checks.md](docs/score-checks.md): do the scores depend on who
  seems to write?
- [docs/skill-tests.md](docs/skill-tests.md) and
  [docs/coding-exercises.md](docs/coding-exercises.md): tests per skill, and
  running the code of applicants
- [docs/llm-usage.md](docs/llm-usage.md): costs, budgets and a company's own
  model
- [docs/background-jobs.md](docs/background-jobs.md): the queue and its worker
- [docs/house-adverts.md](docs/house-adverts.md): adverts of whoever runs the
  board, who gets the mail, and how the two roles of an admin stay apart
- [docs/structured-profile.md](docs/structured-profile.md): skills,
  experience and education
- [docs/cv-import.md](docs/cv-import.md): filling in a profile from the CV
- [docs/matching.md](docs/matching.md): how the match score is worked out
- [docs/talent-pool.md](docs/talent-pool.md): who finds whom, and what is shown
- [docs/talent-invitations.md](docs/talent-invitations.md): the shortlist of an
  advert and inviting people from the pool
- [docs/advert-drafting.md](docs/advert-drafting.md): drafts and remarks

## Licence

MIT, see [LICENSE](LICENSE).
