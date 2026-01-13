# job-portal

A job board: employers post job adverts, candidates search them and apply.

Work in progress. What works so far:

- Accounts for candidates and employers, email confirmation and password reset
- Companies with owners and members, invitations by email
- Job adverts with a Markdown description, location, remote policy, salary
  range and tags; drafts, publishing, closing
- A public list of open adverts and a page per advert

## Stack

AdonisJS 6 (TypeScript) with Lucid on PostgreSQL 17, Inertia.js with React,
Tailwind CSS, VineJS for validation and Japa for tests.

## Running it

```bash
docker compose up --build
```

The app is on http://localhost:4432 and the mail catcher on
http://localhost:8032.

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
