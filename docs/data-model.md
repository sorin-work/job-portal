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
