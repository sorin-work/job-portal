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

## Language models

See [llm.md](llm.md). Neither table holds anything about people.

- `llm_connections`: name, `kind` (`openai_compatible` or `anthropic`),
  `base_url`, `model`, the `api_key` encrypted with the app key (null when
  the server needs none), `timeout_seconds`, `thinking_tokens`, `enabled`.
- `llm_assignments`: which connection serves a `purpose` (the key). No row
  means the same as `default`; a null `connection_id` is the connection from
  the `LLM_*` variables. A connection in use cannot be deleted.

## Interviews

See [interviews.md](interviews.md).

- `interview_guides`: one per advert (`job_id` is unique): `enabled`,
  `invite_everyone`, `introduction`, `topics` (a list of `{title, lookFor}`),
  `minutes`, `max_questions`.
- `interviews`: one per application (`application_id` is unique). `status` is
  `invited`, `active`, `finished` or `person`; `end_reason` of a finished one
  is `complete`, `time`, `abandoned` or `technical`, and `finished_at` is set
  exactly while it is finished. `guide` is a copy from the start.
  `seconds_used` and `question_opened_at` are the clock, `turn_token` and
  `turn_alive_at` the claim of the request that is asking the model.
  `terms_version` is the explanation the candidate agreed to.
- `interview_messages`: `position` (unique per interview), `role`
  (`interviewer` or `candidate`), `topic` (index into the guide's topics),
  `follow_up` and `body`.
- `interview_scorecards`: at most one per interview, see
  [scorecards.md](scorecards.md). `topics` is a list of `{title, score, gap,
reason, quotes}`, null until there is one. `interview_finished_at` is the
  end of the interview it is about; when `interviews.finished_at` is another,
  it is out of date. `run_token` and `run_alive_at` are the claim of who is
  asking the model, `tries`, `tries_for`, `next_try_at` and `problem` the
  record of what failed.
- `interview_score_corrections`: a person's `score` for a `topic` (unique per
  scorecard), null for "not enough to say", with `reason`, `corrected_by_id`
  and `corrected_at`.

## Deleting an account

Foreign keys decide most of it: a deleted user's profile, saved jobs, alerts,
tokens, memberships and ratings are deleted with the row (`CASCADE`), while
adverts, notes, history and audit entries keep their row with a null user
(`SET NULL`). Applications are anonymised by `deleteAccount` in
`app/services/account_deletion.ts` before the user row goes; their interviews
are deleted with everything said in them, scorecards and corrections
included.
