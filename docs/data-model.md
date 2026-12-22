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
- `tags` and `job_tags`: tags shared by all companies, matched by slug. The
  skills on profiles use the same table, so a tag is public only while an
  open advert has it (the `listed` scope of the model). `job_tags.required`
  and `min_years` say what the advert asks for, see [matching.md](matching.md).

Whether an advert has gaps ("[salary range]") is not stored; it is read from
the text when somebody publishes it, see [advert-drafting.md](advert-drafting.md).

A job's public address is `/jobs/<id>-<slug>`. The id is what counts; an
old slug redirects to the current one.

## Candidates and applications

- `candidate_profiles`: one row per candidate (`user_id` is the key):
  headline, location, phone, summary and the stored CV (`cv_path`, the
  original `cv_name`, `cv_size`).
- `candidate_skills`, `candidate_experiences`, `candidate_educations`: the
  structured profile, see [structured-profile.md](structured-profile.md).
- `cv_imports`: suggestions from the CV until the candidate has decided, one
  row per candidate, a week at most. See [cv-import.md](cv-import.md).
- `screening_questions`: up to ten per advert, `text` or `yes_no`, in
  `position` order.
- `applications`: one per candidate and advert (unique on both). A copy of
  the candidate's name, email, phone and headline, of the structured profile
  (`profile_snapshot`, JSON with a version), the cover letter and the
  path of its own CV copy. `status` is one of `new`, `reviewing`,
- `candidate_preferences`: one row per candidate (`user_id` is the key):
  `open_to_work`, `available_from`, `hours_per_week`, minimum pay (`min_pay`,
  `min_pay_currency`, `min_pay_period`, private unless `share_min_pay`),
  `employment_types`, `remote_policies`, `time_zone`, `work_permits`. See
  [work-preferences.md](work-preferences.md).
- `screening_questions`: up to ten per advert, `text` or `yes_no`, in
  `position` order.
- `applications`: one per candidate and advert (unique on both). A copy of
  the candidate's name, email, phone and headline, the cover letter, the
  path of its own CV copy and `preferences` (JSON, never with a private
  minimum pay). `status` is one of `new`, `reviewing`,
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

## Talent pool

See [talent-pool.md](talent-pool.md).

- `talent_profiles`: one row per candidate who opened the settings and saved
  or switched on. `public_id` stands for the user in front of companies,
  `visible_since` is null while the switch is off. `search_text`,
  `hidden_keys` and `withheld_tag_ids` are worked out from the profile;
  `search_vector` is generated from the text, with a GIN index.
- `talent_company_choices`: companies the candidate added to the hidden ones,
  or lets in although they worked there.
- `contact_requests`: one per candidate and advert (unique on both), with the
  message, `status` (`pending`, `accepted`, `declined`, `ended`) and
  `expires_at`. The `shared_` columns are copies of what the candidate shared;
  a check keeps them empty unless the status is `accepted`.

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

Foreign keys decide most of it: a deleted user's profile, skills, experience,
education, suggestions from the CV, saved jobs, alerts, tokens, memberships and ratings are deleted with the row (`CASCADE`), while
adverts, notes, history and audit entries keep their row with a null user
Foreign keys decide most of it: a deleted user's profile, preferences, saved
jobs, alerts, tokens, memberships and ratings are deleted with the row
(`CASCADE`), while adverts, notes, history and audit entries keep their row with a null user
education, talent pool entry, contact requests, saved jobs, alerts, tokens,
memberships and ratings are deleted with the row (`CASCADE`), while adverts, notes, history and audit entries keep their row with a null user
(`SET NULL`). Applications are anonymised by `deleteAccount` in
`app/services/account_deletion.ts` before the user row goes. It also deletes
tags that only the skills of this user had.
`app/services/account_deletion.ts` before the user row goes. Identity
checks go with the account too, and the provider is asked to delete its
session.
`app/services/account_deletion.ts` before the user row goes; their interviews
are deleted with everything said in them, scorecards and corrections
included.
