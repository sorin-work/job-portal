# Changelog

All notable changes to this project. Dates are when a version was tagged
on my machine; there are no releases on a registry.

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
