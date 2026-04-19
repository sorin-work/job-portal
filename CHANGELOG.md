# Changelog

All notable changes to this project. Dates are when a version was tagged
on my machine; there are no releases on a registry.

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
