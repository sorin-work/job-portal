# Data model

All tables live in one PostgreSQL database. Migrations are in
`database/migrations`, models in `app/models`.

## Accounts

- `users`: email (stored in lower case, unique), scrypt password hash,
  `role` (`candidate`, `employer` or `admin`) and `email_verified_at`.
- `user_tokens`: single-use tokens for password reset. Only a SHA-256 hash
  of the token is stored, with an expiry and the time it was used.

## Companies

- `companies`: name, unique `slug`, website, location, about, and
  `suspended_at` for moderation.
- `company_members`: links an employer account to its company with a role,
  `owner` or `member`. `user_id` is unique: an employer belongs to one
  company.
- `company_invitations`: an email address, a role and the hash of the
  token in the invitation link. Valid for 7 days, used once.

## Adverts

- `jobs`: title, `slug` (from the title), Markdown `description` and the
  sanitised `description_html` made from it on save, location,
  `remote_policy`, `employment_type`, `seniority`, salary range
  (`salary_min`, `salary_max`, `salary_currency`, `salary_period`), `status`
  (`draft`, `published`, `closed`, `expired`), `advert_days` and the dates
  `published_at`, `expires_at`, `closed_at`.
- `search_vector`: a generated `tsvector` column over title, tags, location
  and description, with a GIN index. `tags_text` holds the tag names for it.
- `tags` and `job_tags`: tags shared by all companies, matched by slug.

A job's public address is `/jobs/<id>-<slug>`. The id is what counts; an
old slug redirects to the current one.

## Candidates and applications

- `candidate_profiles`: one row per candidate (`user_id` is the key):
  headline, location, phone, summary and the stored CV (`cv_path`, the
  original `cv_name`, `cv_size`).
- `screening_questions`: up to ten per advert, `text` or `yes_no`, in
  `position` order.
- `applications`: one per candidate and advert (unique on both). A copy of
  the candidate's name, email, phone and headline, the cover letter and the
  path of its own CV copy. `status` is one of `new`, `reviewing`,
  `interview`, `offer`, `hired`, `rejected`, `withdrawn`. `candidate_id`
  becomes null and `anonymised_at` is set when the candidate deletes their
  account.
- `application_answers`: the answer to each question.
- `application_status_changes`: every move with `from_status`, `to_status`,
  who made it and when. The first row is the application itself.
- `application_notes` and `application_ratings`: the team's notes and one
  score (1 to 5) per member.

## Identity checks

- `identity_verifications`: one row per check of a candidate: `provider`,
  our random `reference`, the `provider_session_id`, `status` (`pending`,
  `processing`, `verified`, `failed`, `expired`, `cancelled`), a `reason`
  code after a failure, `name_match` (`matches`, `differs`, `outdated`,
  `unknown`, or null before the comparison) and `verified_at`. At most one
  unfinished check per person. Nothing from the document is stored.
- `identity_redactions`: provider sessions of deleted accounts that the
  provider still has to delete. No link to a person; a row goes once the
  provider confirms.
- `jobs.asks_identity`: the advert invites applicants to have a check.

## Candidate tools

- `saved_jobs`: user and advert.
- `job_alerts`: a name, the search as a query string, `daily` or `weekly`,
  `last_sent_at` and the token of the unsubscribe link.

## Moderation and records

- `job_reports`: reason, details, `open`, `dismissed` or `actioned`, who
  resolved it.
- `jobs.hidden_at`, `hidden_reason`, `hidden_by_id`: set by a moderator.
  `companies.suspended_at` and `suspended_reason` likewise.
- `audit_logs`: who (id and email, kept after the account is gone), the
  company, the action, the subject, short `meta` values and the IP.
- `rate_limits`: counters of the rate limiter.

## Deleting an account

Foreign keys decide most of it: a deleted user's profile, saved jobs, alerts,
tokens, memberships and ratings are deleted with the row (`CASCADE`), while
adverts, notes, history and audit entries keep their row with a null user
(`SET NULL`). Applications are anonymised by `deleteAccount` in
`app/services/account_deletion.ts` before the user row goes. Identity
checks go with the account too, and the provider is asked to delete its
session.
