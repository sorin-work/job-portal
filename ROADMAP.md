# Roadmap

Things I might add to job-portal. The board covers the whole loop today
(post, search, apply, review, hire, moderate, delete your data), so nothing
here is promised or scheduled. These are ideas, written down with enough
detail that I (or anyone else) can pick one up later without starting from
zero. Items may change, move between groups or be dropped.

What the app does today is in the [README](README.md) and the notes under
[docs/](docs/). Several items below are limits I knew about when I built a
feature and left out on purpose; those sections say where the current code
cuts the corner.

- **Next**: small or well understood. I would start with these.
- **Later**: worth doing, but bigger or waiting on a decision.
- **Maybe**: not sure yet that they are worth the extra complexity.

Sizes are rough: **S** is an evening or two, **M** a few evenings up to a
couple of weekends, **L** several weeks of spare time.

Each item is meant to fit in one pull request and to be covered by the test
suite. There are no browser tests: `tests/unit` covers the pure functions in
`app/domain`, and `tests/functional` sends HTTP requests to the app running
against the `job_portal_test` database, each test in a transaction that is
rolled back. So logic worth testing (matching, scoring, normalising,
deciding who may see what) belongs in `app/domain`, not inside a controller
or a React component; the pages import the same modules through the
`@domain` alias. Database changes bring their own migration under
`database/migrations`, and CI checks that every migration rolls back. File
names below are relative to the repository root.

"Depends on" lists real prerequisites only. Items that merely touch the same
file are not listed there; the bigger overlaps are mentioned in the items.

## Overview

| #   | Item                                             | Group | Area       | Size | Depends on |
| --- | ------------------------------------------------ | ----- | ---------- | ---- | ---------- |
| 1   | A durable mail queue                             | Next  | ops        | M    | -          |
| 2   | One scheduler at a time, alerts in batches       | Next  | ops        | S    | -          |
| 3   | Download my data                                 | Next  | privacy    | M    | -          |
| 4   | Notes, ratings and the audit log after deletion  | Next  | privacy    | S    | -          |
| 5   | Retention: old applications are anonymised       | Next  | privacy    | M    | 4          |
| 6   | Change the email address                         | Next  | accounts   | S    | -          |
| 7   | Reject several applicants at once                | Next  | applicants | M    | -          |
| 8   | Better search: prefixes, company names, synonyms | Next  | search     | M    | -          |
| 9   | Salary filter across periods                     | Next  | search     | S    | -          |
| 10  | Database sessions and signing out everywhere     | Later | security   | M    | -          |
| 11  | Two-step sign-in                                 | Later | security   | M    | 10         |
| 12  | More than one company per account                | Later | companies  | L    | -          |
| 13  | Company logos and verified companies             | Later | companies  | M    | -          |
| 14  | Message templates per company                    | Later | applicants | M    | 7          |
| 15  | Server-side rendering of public pages            | Later | seo        | M    | -          |
| 16  | Admin tools for accounts                         | Later | moderation | M    | -          |
| 17  | Accessibility checks in the test suite           | Later | ui         | M    | -          |
| 18  | Messages between employer and candidate          | Maybe | applicants | L    | 1          |
| 19  | Scanning uploads and reading CV text             | Maybe | files      | L    | 1          |
| 20  | Feeds for other job sites                        | Maybe | seo        | M    | -          |

## Next

### 1. A durable mail queue

Every email goes through `mail.sendLater` with the in-memory messenger of
`@adonisjs/mail`. The request returns before the email is sent, which is
good, but if the process stops in between (a deploy, a crash, the
container being moved) the email is gone and nobody knows. That is fine for
an alert digest, bad for a password reset and worse for a rejection, which
the candidate is owed. `docs/operations.md` already says so.

- Data: an `outbound_emails` table with the mail class name, its
  serialised arguments (ids only, not rendered HTML), `status`
  (`pending`, `sent`, `failed`), `attempts`, `last_error`, `send_after`,
  `created_at`.
- A custom messenger registered in `config/mail.ts` (the package lets you
  replace `sendLater`'s messenger) that inserts a row instead of sending.
  `scheduler:work` gets a third task that picks pending rows with
  `FOR UPDATE SKIP LOCKED`, rebuilds the mail from the ids and sends it.
- Retries with a growing delay (1, 5, 30 minutes, then give up); failed
  rows show on a small admin page next to the audit log.
- Tricky: a mail class built from ids reads the data at sending time. For
  the status emails that is what we want; for the rejection of an
  application whose candidate deleted their account in between, the
  sender has to drop the row quietly (the address is gone).
- Tricky: tests use `mail.fake()`, which replaces the messenger. The fake
  must still win, so the queue messenger is only installed outside tests.
- Undecided: a queue library (BullMQ needs Redis, which the stack does not
  have) or the table above. I lean towards the table: one more service in
  compose for a few hundred emails a day is not worth it.
- Tests: the messenger stores a row; the worker sends it, retries a failing
  transport and stops after the last attempt.

### 2. One scheduler at a time, alerts in batches

`scheduler:work` runs every task in a loop without any lock. Two instances
(two replicas, or a manual `node ace alerts:send` while the loop runs) can
send the same alert digest twice, because both read `last_sent_at` before
either writes it. `sendDueAlerts` in `app/services/alert_service.ts` also
loads every alert with its user into memory and runs one search per alert.

- Take a PostgreSQL advisory lock (`pg_try_advisory_lock`) per task at the
  start of each run and skip the run when another process holds it.
- Claim alerts in batches with an `UPDATE ... SET last_sent_at = now()
WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED LIMIT 200) RETURNING *`,
  then search and send for that batch. A crash after the claim loses one
  digest instead of sending two, which I think is the right side to err on.
- Move the due check (`isDue` in `app/domain/alerts.ts`) into SQL so only
  due alerts are loaded; keep the function for the unit tests and as the
  definition.
- Tricky: the hour of slack in `isDue` exists because the loop runs every
  15 minutes. With claims in SQL the same slack has to be in the query.
- Tests: two concurrent `sendDueAlerts` calls send one email; a batch of 250
  alerts is handled in two rounds.

### 3. Download my data

Candidates can delete their account but cannot see everything the app
holds about them. Under the GDPR they may ask for it, and today that would
be a manual database query.

- `GET /account/export` builds a ZIP: `account.json` (the user row without
  the password hash), `profile.json`, `applications.json` (what was sent,
  the stage history the candidate already sees, the dates), `alerts.json`,
  `saved_jobs.json`, and the CV files.
- Notes and ratings: they are about the candidate, written by the company.
  The legal answer is probably that they belong in a full access request.
  I would include them in a separate `employer_notes.json` with a line in
  the README of the archive, and make it a decision recorded in the PR.
- Build it in a pure function in `app/domain/data_export.ts` that takes the
  loaded records and returns the file list, so the shape is unit tested;
  the controller only loads and zips (`archiver` or `yazl`).
- Rate limit it (one an hour) and record it in the audit log.
- Undecided: employers' own data (their adverts and actions) belongs to the
  company more than to the person. I would leave employers out at first.
- Tests: the archive lists every application and none of another user's;
  the CV in the archive is the application's copy.

### 4. Notes, ratings and the audit log after deletion

`deleteAccount` in `app/services/account_deletion.ts` anonymises a
candidate's applications but keeps the company's notes and ratings on them,
and the audit log keeps `actor_email` of deleted employers for good. Both
were deliberate shortcuts: the notes are the company's records, and an
audit log that forgets who did something is less useful. But a note like
"lives near the office, has two kids" is personal data that outlives the
person's wish to be forgotten.

- Notes: on deletion, replace the body of every note on the anonymised
  applications with "Removed when the candidate deleted their account"
  and keep author and date. Ratings can stay; a number without a person is
  not personal data.
- Audit log: keep `actor_email` for a set time (say 12 months, a setting),
  then replace it with "former member". A scheduler task does it, with an
  index on `created_at` (it exists).
- The privacy page (`inertia/pages/privacy.tsx`) and
  `docs/data-model.md` must say the new rules.
- Tests: deleting a candidate clears note bodies; the retention task
  rewrites old emails only.

### 5. Retention: old applications are anonymised

Applications live forever unless the candidate deletes their account. Most
companies should not keep a rejected applicant's CV for years, and job
boards usually promise a limit.

- A company setting, `retention_months` (default 12, empty for "keep"),
  on the company page for owners.
- A scheduler task anonymises applications that are decided (hired,
  rejected, withdrawn) and older than the limit, using the same code as
  account deletion. That code moves to `app/services/anonymise.ts` so both
  paths share it (and item 4's note rule).
- The candidate keeps their own view: their application page shows "the
  company removed the details after N months".
- Tricky: hired applicants are now employees; the company keeps their data
  elsewhere. Anonymising them here is still right, but the wording on the
  setting has to say what happens.
- Depends on 4, so the notes rule is settled first.
- Tests: the task picks decided, old applications only; files are deleted.

### 6. Change the email address

The account page says "the email address cannot be changed yet". Sign-in,
password reset and verification all hang on the address, and applications
keep a copy of it (`applications.candidate_email`).

- `POST /account/email` with the new address and the current password.
  The address is not changed yet: a signed link goes to the new address
  (the same mechanism as `emailVerificationUrl` in `app/services/links.ts`,
  with the new address in the signed query), and a notice to the old one.
- Following the link changes `users.email` and sets `email_verified_at`.
  Open applications get the new address too, so status emails reach the
  candidate; decided ones keep the old copy.
- Tricky: invitations are matched by address. An open invitation to the
  old address should keep working for this account; match it by user once
  it is accepted.
- Tricky: the sign-in rate limit is keyed by IP and address; changing the
  address must not be a way around a block.
- Tests: the change only happens after the link; a taken address is
  refused; the old link stops working after another change.

### 7. Reject several applicants at once

A popular advert gets a hundred applications and most get a no. Today each
needs a click on its page and the rejection email goes out one by one. That
is slow enough that employers will simply stop answering, which is the
worst outcome for candidates.

- Checkboxes on `inertia/pages/employer/applicants/index.tsx` and a "Reject
  selected" button; `POST /employer/jobs/:id/applicants/reject` with the
  ids.
- The service loops through `moveApplication` in
  `app/services/pipeline_service.ts` so history, audit and emails stay
  exactly as for one move. Ids of another advert or company are ignored,
  not an error.
- An optional delay: rejections go out the next morning instead of at
  once, which reads less like a machine. Needs item 1 for `send_after`.
- Tricky: a page shows 50 applicants; "select all 180" needs a server-side
  selection (all in this stage) rather than a list of ids.
- Tests: only the company's applicants move; one history row and one email
  each; withdrawn applicants are skipped.

### 8. Better search: prefixes, company names, synonyms

`applyJobSearch` in `app/services/job_search_service.ts` uses
`websearch_to_tsquery('english', ...)` on a generated `search_vector`.
That gives stemming and phrases, but "java" does not find "javascript",
"react" does not find "React.js", a company name is not searched at all
(the vector only covers the advert's own columns and `tags_text`), and the
English dictionary stems German or Romanian adverts badly.

- Prefix matching for the last word as the user types it: build the
  tsquery from the parsed words with `:*` on the last one, in a pure
  function in `app/domain/job_search.ts` that escapes the input (tsquery
  syntax errors must never reach Postgres).
- Company names: a `company_name` column on `jobs`, kept up to date when the
  company is renamed (one `UPDATE` in `CompanyController.update`), added to
  the vector with weight B.
- Synonyms: a small list in the domain ("js" for "javascript", "k8s" for
  "kubernetes") applied to the query, not to the stored text, so it can
  change without a reindex.
- Undecided: per-advert languages (`simple` config for non-English) or
  `pg_trgm` for typos. I would measure on the demo data copied many times
  before adding an index type.
- Tests: unit tests for the query builder (escaping, prefix, synonyms);
  functional tests for the new matches and that ranking still puts title
  matches first.

### 9. Salary filter across periods

The salary filter compares yearly salaries in one currency; adverts paid
by the hour or month are left out of it (`applyJobSearch`, and the README
says so). Many contract and part-time adverts are exactly those.

- A pure `yearlyEquivalent(range)` in `app/domain/salary.ts`: month times
  12, hour times a setting (say 1,700 working hours). Stored as
  `salary_year_min` and `salary_year_max` on save, so the filter stays a
  plain comparison with an index.
- The filter shows "about €X a year" in the job card when the advert is
  not yearly, so the comparison is visible.
- Currencies stay separate. Converting needs exchange rates and a source
  for them; that is not worth it for a filter.
- Tests: the equivalents, a monthly advert found by a yearly filter.

## Later

### 10. Database sessions and signing out everywhere

Sessions use the cookie store (`config/session.ts`). There is nothing on
the server to end, so a stolen session cookie works until it expires (8
hours), and a password change only renews the current session.

- The session package has a database store (`stores.database()`); a
  migration for the sessions table and `SESSION_DRIVER=database` in
  compose.
- A `user_id` column on sessions so "sign out everywhere" and a password
  change can delete the others. The account page lists active sessions
  with a rough device and last use.
- Tricky: the tests use the memory store and must keep doing so.
- Tests: a password change ends other sessions; signing out everywhere
  keeps the current one.

### 11. Two-step sign-in

Employer accounts see CVs of many people and admins can hide adverts. A
password alone is thin for both.

- TOTP with a library such as `otpauth`: setup on the account page with a
  QR code, ten recovery codes stored hashed like `user_tokens`.
- Sign-in becomes two steps; the second has its own rate limit in
  `start/limiter.ts`.
- Undecided: required for admins, optional for others? I lean towards
  required for admins and owners of companies with more than a few
  members.
- Depends on 10: turning it on should end the other sessions.
- Tests: setup, sign-in with a code, a recovery code works once, the limit.

### 12. More than one company per account

`company_members.user_id` is unique: an employer belongs to exactly one
company, and after leaving or being removed the account has no way to
create or join another (it gets a 403 on `/employer`). Recruiters who work
for two clients need two accounts with two addresses.

- Drop the unique index; `EmployerMiddleware` picks the current company
  from the session, with a switcher in the header.
- `/employer/companies/new` to create one, also offered on the 403 page.
- Every employer route already scopes through `ctx.company`, so the change
  is mostly the middleware and the invitation acceptance, which today
  refuses addresses that already belong to a company.
- Tricky: emails ("a new application") must say which company they are
  about; the dashboard and activity pages per company.
- Tests: the scoping tests run once per company of the same user; switching
  never leaks the other company's applicants.

### 13. Company logos and verified companies

Adverts show a company name only. Candidates trust adverts with a logo and
a sign that someone checked the company, and scam reports (the most common
report reason in the demo) are mostly about companies that do not exist.

- Logo upload on the company page: PNG or JPEG, small, resized on upload
  (`sharp`), stored like CVs but served publicly with a long cache.
- A `verified_at` set by an admin on `/admin/companies`, after checking the
  website and a domain email. Verified companies get a mark on adverts.
- Undecided: automatic verification by email domain (an owner with
  `@acme.com` and a website `acme.com`). Easy to fake with a lookalike
  domain, so maybe only as a hint for the admin.
- Tests: upload validation, the mark only after verification.

### 14. Message templates per company

The status emails (`resources/views/emails/application_status.edge`) are
the same for every company. Many want their own wording, especially for
rejections, and their own sign-off.

- A `message_templates` table per company and stage (interview, offer,
  hired, rejected) with a subject and a Markdown body with a few
  placeholders (`{{ name }}`, `{{ job }}`), rendered through
  `renderMarkdown` so the HTML stays sanitised.
- A preview on the company page, like the advert preview.
- Depends on 7, since templates matter most for bulk rejections.
- Tricky: placeholders must be a closed list rendered by our code, not Edge
  templates written by users.
- Tests: rendering with placeholders, script tags removed, the default when
  no template exists.

### 15. Server-side rendering of public pages

Job and company pages render their meta tags and JSON-LD on the server
(the `meta` view prop in `resources/views/inertia_layout.edge`), but the
page body is rendered in the browser. Search engines that run JavaScript
see it; others and link previews see an empty `<div>`.

- `@adonisjs/inertia` supports SSR with a second Vite entry
  (`inertia/app/ssr.tsx`) and `ssr.pages` to limit it to `jobs/index`,
  `jobs/show`, `companies/show` and `home`.
- The production image gains the SSR bundle; the build hook already runs
  Vite.
- Tricky: pages must not touch `window` while rendering; `login.tsx`
  already guards `window.location`, others (the alert button) need a look.
- Tricky: the content security policy and the nonce on inline scripts that
  SSR adds.
- Tests: the HTML of a job page contains the title and description text.

### 16. Admin tools for accounts

`/admin/users` is a read-only list. An admin cannot disable an abusive
account, make another admin or resend a confirmation, and admin accounts
cannot be deleted at all (`deleteAccount` refuses them).

- `users.disabled_at` checked by the auth middleware and at sign-in;
  disabling ends the account's sessions (needs item 10 to be complete).
- Make or remove admins, with at least one admin left, recorded in the
  audit log.
- Tricky: disabling an employer who is the only owner leaves a company
  without an active owner; the page should say so.
- Tests: a disabled account cannot sign in; the last admin stays.

### 17. Accessibility checks in the test suite

The UI had one accessibility pass (labels, a skip link, focus outlines,
`aria-live` on flash messages), but nothing keeps it that way, and there
are no browser tests to run axe in.

- Japa has a browser client plugin with Playwright. A small `browser`
  suite that signs in as each demo role and runs `axe-core` on the main
  pages: search, job page, apply, applicants, application, admin reports.
- Keep it out of the default `npm test` (it needs a browser) and run it in
  CI as its own job.
- Fix what it finds in the same PR, or list it.
- Tests: the suite itself.

## Maybe

### 18. Messages between employer and candidate

Today the employer emails the candidate from their own mail program after
an interview stage, and the conversation leaves the app. Keeping it in the
app would give both sides one history, but it turns the board into a
messaging product with notifications, unread counts and abuse handling.

- `application_messages` with sender, body (plain text), read time; both
  sides see the thread on the application page; an email notification per
  message through the queue of item 1.
- Tricky: replies by email (an inbound address per thread) are what people
  expect and a whole project on their own.
- Undecided whether this is worth it over a good "contact the candidate"
  mailto link.

### 19. Scanning uploads and reading CV text

CVs are checked by their first bytes and size, nothing more. A PDF can
carry scripts and links that some viewers follow. And employers cannot
search applicants by what is in their CV.

- A ClamAV container in compose and a scan step after upload (in the queue
  of item 1, the file marked "pending scan" until it is clean).
- Text extraction (`pdftotext`) into a column with a full-text index, for
  "find applicants who mention Kubernetes" within an advert.
- Tricky: extracted text is more personal data, and it must go with the
  file on deletion and in the export of item 3.

### 20. Feeds for other job sites

Aggregators and some search engines take XML feeds of adverts. That brings
traffic without SEO work, but each site has its own format and rules.

- `GET /feeds/jobs.xml` in a common format (the Indeed-style XML most
  aggregators accept), built by a pure function from listed adverts.
- A per-company switch to opt out of feeds.
- Undecided: which formats are still used. I would add one and see whether
  anyone reads it before adding more.
