# job-portal

A job board. Employers post job adverts and work through the applicants
with their team; candidates search the adverts, apply with a CV and follow
their applications. Admins look after reports and can hide adverts or
suspend companies.

I built it as a complete, working example of a small hiring product: real
accounts and email, file uploads, search, a pipeline and the dull parts
(moderation, limits, deleting your data) that a real one needs.

## Features

- **Accounts**: candidates, employer members and admins; email confirmation
  and password reset by email
- **Companies**: owners and members, invitations by email
- **Adverts**: Markdown description (sanitised), location and remote policy,
  salary range and currency, employment type, seniority, tags, screening
  questions; drafts, publishing for 7 to 90 days, closing, expiry
- **Search**: full-text search in PostgreSQL with filters and pages,
  SEO-friendly job pages with structured data, a sitemap
- **Candidates**: a profile with a PDF CV, applying with a cover letter and
  answers, withdrawing, saved jobs, job alerts by email
- **Applicants**: stages from new to hired or rejected, notes, ratings per
  team member, history, emails to the candidate at each decision
- **Moderation**: reports, hiding adverts, suspending companies

The full list is in [CHANGELOG.md](CHANGELOG.md).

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

Open http://localhost:4432. Emails go to mailpit at http://localhost:8032.

## Development

You need Node 22 and the database from the compose file:

```bash
docker compose up -d db mailpit
cp .env.example .env
node ace generate:key
npm install
node ace migration:run
npm run dev
```

## Tests

```bash
npm test
```

The functional tests use the `job_portal_test` database, which the compose
file creates on the first start of the `db` container.

## Licence

MIT, see [LICENSE](LICENSE).
