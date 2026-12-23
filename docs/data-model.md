# Data model

All tables live in one PostgreSQL database. Migrations are in
`database/migrations`, models in `app/models`.

## Accounts

- `users`: email (stored in lower case, unique), scrypt password hash,
  `role` (`candidate`, `employer` or `admin`) and `email_verified_at`.
- `user_tokens`: single-use tokens for password reset. Only a SHA-256 hash
  of the token is stored, with an expiry and the time it was used.
- `notifications`: what is at somebody's bell, one row per person and event: the name of
  the email, its ids, where it leads, `read_at`, and `in_summary` while it waits for the
  daily summary. `company_id` for news about the work for a company. No texts and no
  names. Deleted after 90 days. See [notifications.md](notifications.md).
- `notification_settings`: per person `choices` (the kinds that do not come by email at
  once), `time_zone` and `summary_at`.
- `time_choices`: `more_time`, `half` or `double`, for people who want it every time; no
  row is the usual time. No date and no reason, on purpose. See
  [adjustments.md](adjustments.md#technical).

## Companies

- `companies`: name, unique `slug`, website, location, about, and
  `suspended_at` for moderation. `is_house` marks the company of whoever runs
  the board: at most one, never suspended, and admins work for it without a row
  in `company_members`. See [house-adverts.md](house-adverts.md).
- `company_members`: links an employer account to its company with a role,
  `owner`, `recruiter`, `hiring_manager` or `interviewer`. `user_id` is unique: an
  employer belongs to one company.
- `company_member_adverts` and `company_member_applicants`: the adverts given to a
  hiring manager and the applicants given to an interviewer. See
  [team-roles.md](team-roles.md#tables).
- `company_invitations`: an email address, a role and the hash of the
  token in the invitation link. Valid for 7 days, used once.
- `api_tokens`: a company's tokens for the public API: `handle` finds one,
  `token_hash` (SHA-256) proves it, `scopes`, `expires_at`, `last_used_at`,
  `revoked_at`. One works only while `created_by_id` is an owner.
- `webhooks` and `webhook_deliveries`: addresses that hear about applications,
  with an encrypted secret, and what was sent to them: ids, state, tries and
  status. Kept for 30 days, deletions until they have arrived. See
  [public-api.md](public-api.md#tables).
  Rows with `service` `slack` or `teams` are channels: `secret` is their whole
  address, encrypted, `url` only the server, and `job_id` the one advert they are
  about. See [slack-and-teams.md](slack-and-teams.md#tables).
- `house_mail_mutes`: mail about the board's own adverts that an admin turned
  off, by `user_id` and `topic`.

## Adverts

- `jobs`: title, `slug` (from the title), Markdown `description` and the
  sanitised `description_html` made from it on save, location,
  `remote_policy`, `employment_type`, `seniority`, salary range
  (`salary_min`, `salary_max`, `salary_currency`, `salary_period`), `status`
  (`draft`, `published`, `closed`, `expired`), `advert_days` and the dates
  `published_at`, `expires_at`, `closed_at`. `first_published_at` stays when an
  advert is put back up, which sets `published_at` again, see
  [hiring-analytics.md](hiring-analytics.md). `client` says for whom the board's
  own company looks ("a logistics company in Rotterdam"), null for all others.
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
- `candidate_links`: links on a profile. `github_id` (unique) and `confirmed_at`
  only for a GitHub account the candidate signed in to. See
  [profile-sources.md](profile-sources.md).
- `cv_imports`: suggestions from the CV, GitHub or a LinkedIn file (`source`)
  until the candidate has decided, one row per candidate and source, a week at
  most. See [cv-import.md](cv-import.md) and
  [profile-sources.md](profile-sources.md).
- `candidate_preferences`: one row per candidate (`user_id` is the key):
  `open_to_work`, `available_from`, `hours_per_week`, minimum pay (`min_pay`,
  `min_pay_currency`, `min_pay_period`, private unless `share_min_pay`),
  `employment_types`, `remote_policies`, `time_zone`, `work_permits`. See
  [work-preferences.md](work-preferences.md).
- `screening_questions`: up to ten per advert, `text` or `yes_no`, in
  `position` order.
- `applications`: one per candidate and advert (unique on both). A copy of
  the candidate's name, email, phone and headline, of the structured profile
  (`profile_snapshot`, JSON with a version), the cover letter, the path of its
  own CV copy and `preferences` (JSON, never with a private minimum pay). `status` is one of `new`, `reviewing`,
  `interview`, `offer`, `hired`, `rejected`, `withdrawn`. `candidate_id`
  becomes null and `anonymised_at` is set when the candidate deletes their
  account. `fetchable` says that the form told the candidate that the company may
  fetch the application through the API; without it the API shows no personal
  data. `source` is `company_site` when the candidate let the form say that they came
  from the company's own site, see [embedded-jobs.md](embedded-jobs.md).
- `application_answers`: the answer to each question.
- `application_status_changes`: every move with `from_status`, `to_status`,
  who made it and when. The first row is the application itself.
- `application_rejections`: what the company told the candidate with a rejection, next to
  the step it belongs to (`status_change_id`): `reason`, `message` or both. A rejection
  without a word has no row. See [rejections.md](rejections.md).
- `application_notes` and `application_ratings`: the team's notes and one
  score (1 to 5) per member.

## Talks

See [talks.md](talks.md).

- `talks`: a talk about an application, with times on offer or booked. One open or
  booked talk per application (partial unique index).
- `talk_slots`: the times on offer. `talks.slot_id` points at the booked one.
- `talk_people`: the colleagues who take part, and `busy`, the booked time. An
  exclusion constraint keeps anybody from being booked twice at once.

## Interview kits

See [interview-kits.md](interview-kits.md).

- `interview_kits`: what people ask applicants of an advert about, one per advert.
- `interview_forms`: what one colleague wrote about a conversation, one per person and
  application, with a copy of the kit. A draft until `sent_at`, never changed after it.
- `interview_form_corrections`: what its writer said differently later.
- `interview_form_readers`: who reads the forms about an applicant and can write none.

## Offers

See [offers.md](offers.md).

- `offer_templates`: `company_id`, `name`, `body` with placeholders.
- `offers`: `application_id`, `version` (null for a draft), `status` (`draft`,
  `sent`, `accepted`, `declined`, `withdrawn`, `expired`, `called_off`), the
  terms (`role`, `kind`, `pay_cents`, `pay_currency`, `pay_period`,
  `hours_per_week`, `start_date`, `end_date`, `valid_until`), `body`, and what
  was sent: `record` (JSON as text), `record_hash`, `signing`, `sent_at`,
  `expires_at`. Then `accepted_at` and `signed_name`, or `ended_at` with
  `decline_reason` or `withdrawn_because`. Partial unique indexes allow one
  draft and one of `sent` and `accepted` per application.
- `offer_signings`: at most one per offer: the session at an outside signing
  provider.

## Contractors

See [contractors.md](contractors.md). Time is in minutes and money in hundredths
of the currency.

- `engagements`: somebody who was hired works by the hour: `company_id`,
  `application_id`, `contractor_id` (null when the account is gone), `offer_id`,
  `title`, `currency`, `weekly_limit_minutes`, `starts_on`, `ends_on`, `time_zone`.
- `engagement_rates`: the rate from a day until the next row.
- `timesheets`: a week by its Monday, or a correction of one. `status` is `draft`,
  `submitted`, `returned` or `approved`; an approved row is never changed. `amount`
  is set from the approval on and can be below zero for a correction.
- `timesheet_days`: minutes and note per day, and the rate once approved.

## Invoices and payouts

See [payments.md](payments.md).

- `billing_profiles`: free text printed below a name, per user or company.
- `invoices`, `invoice_lines`, `invoice_counters`, `invoiced_weeks`: an invoice or credit
  note (`credits_id`), numbered per company without gaps. Triggers refuse changes to what
  is issued. A timesheet is on one invoice at most, per test and real.
- `payout_accounts`: the number of a contractor's account at the provider, and its state.
- `invoice_payments`, `payment_reversals`, `payouts`: attempts to pay, refunds and disputes,
  and the contractor's share. Their `reference` is the idempotency key.
- `payment_events`: what the provider told us, as numbers, for 90 days.
- `payment_mock_objects`: the memory of the test provider.
- `ledger_transactions`, `ledger_entries`: double entry, only ever added to. See
  [payments.md](payments.md).

Amounts are hundredths of the currency.

## Plans

See [plans.md](plans.md). Nothing here is part of the ledger.

- `billing_accounts`: a company as a customer of the provider, one per provider and mode:
  the subscription, its status, the plan and until when it is paid.
- `billing_events`: numbers of events that came, so none counts twice.
- `talent_search_uses`: different searches in the pool per month, as a keyed hash.
- `interview_limit_notices`: owners get one email a month about interviews held back.
- `billing_mock_objects`: the memory of the mock provider.

## Projects

See [projects.md](projects.md).

- `projects`: a project of a company with a number of places, dates and skills.
- `project_adverts`: the adverts that feed it.
- `project_people`: one row per person and project, from the offer on.
- `project_events`: what happened to each, with reasons.

## Referrals

See [referrals.md](referrals.md).

- `referral_offers`: the reward an advert promises now, by `job_id`: `amount`,
  `currency`, `stay_days`.
- `referral_links`: somebody's link to an advert: a random `code`, unique per
  `user_id` and `job_id`.
- `referrals`: an application that came through a link (`application_id` is
  unique), with a copy of the reward as promised, `status` (`applied`,
  `waiting`, `due`, `not_due`, `paid`), `hired_at`, `confirm_from`, `asked_at`
  and who answered and paid. `link_id` is null when the one who referred is
  gone, `application_id` when the applicant is and was not hired. Links that
  were only opened leave no row.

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
  `show_interviews` lets companies see that there is a general interview.
- `talent_company_choices`: companies the candidate added to the hidden ones,
  or lets in although they worked there.
- `contact_requests`: one per candidate and advert (unique on both), with the
  message, `status` (`pending`, `accepted`, `declined`, `ended`) and
  `expires_at`. `kind` is `talk`, `apply` or `interview`; `application_id` is the
  application a yes to an invitation led to, and a check keeps it empty before
  the yes, see [talent-invitations.md](talent-invitations.md). The `shared_` columns are copies of what the candidate shared;
  a check keeps them empty unless the status is `accepted`.

## Moderation and records

- `job_reports`: reason, details, `open`, `dismissed` or `actioned`, who
  resolved it.
- `jobs.hidden_at`, `hidden_reason`, `hidden_by_id`: set by a moderator.
  `companies.suspended_at` and `suspended_reason` likewise.
- `audit_logs`: who (id and email, kept after the account is gone), the
  company, the action, the subject, short `meta` values and the IP.
- `rate_limits`: counters of the rate limiter.

## Background work

- `background_jobs`: work that no request waits for (emails, reading CVs,
  scoring): `kind`, `payload` with ids (null when done), `key`, `user_id`
  (without a foreign key), `status`, `priority`, `attempts`, `run_at`,
  `last_error` (codes only), the claim (`claim_token`, `claimed_until`) and
  `lane`, whose limit it counts for. Done rows are deleted after a day, failed
  ones after 14. See [background-jobs.md](background-jobs.md).

## Language models

See [llm.md](llm.md) and [llm-usage.md](llm-usage.md). None of these tables
holds anything about people.

- `llm_connections`: name, `kind` (`openai_compatible` or `anthropic`),
  `base_url`, `model`, the `api_key` encrypted with the app key (null when
  the server needs none), `timeout_seconds`, `thinking_tokens`, `enabled`,
  `voice` for reading aloud, and `input_price` and `output_price` in millionths
  of a dollar per million tokens, null when unknown.
- `llm_assignments`: which connection serves a `purpose` (the key). No row
  means the same as `default`; a null `connection_id` is the connection from
  the `LLM_*` variables. A connection in use cannot be deleted. `transcription`,
  `speech` and `embedding` have no fallback to `default`.
- `llm_calls`: one row per request to a model: `purpose`, `company_id` (null for
  none), `own_connection`, `connection_id`, `connection_name`, `model`,
  `input_tokens`, `output_tokens`, `duration_ms`, `outcome` and `cost` in
  billionths of a dollar. Null tokens or cost are unknown. Deleted after
  thirteen months.
- `llm_budgets`: `amount` per month for a `company_id`, or the default without
  one; null is no limit. `llm_budget_notices` remembers the emails.
- `company_llm_connections`: a company's own model, one row at most, the key
  encrypted. Deleted when the last member leaves.
- `score_checks`: a run of the invented interviews through the scoring model:
  `set_version`, `prompt_hash`, `connection_name`, `model`, `redacted`,
  `transcripts`, `questions`, `problem`, `finished_at`. See
  [score-checks.md](score-checks.md).
- `score_check_results`: the score of one topic of one invented interview in one
  variant, unique per run and deleted with it.

## Matching by meaning

See [semantic-matching.md](semantic-matching.md#tables).

- `meaning_spaces`: all vectors of one model, with the scale that was measured
  for it. One is `active`, and one can be `building` to replace it.
- `job_vectors` and `profile_vectors`: per space and advert or user, the hash of
  the text, a `state` and the vector as `real[]`, null unless it is `ready`. The
  tables are the same without pgvector.
- `meaning_consents`: candidates who agreed that their profile goes to the model,
  with the version of the explanation. No row is a no.

## Interviews

See [interviews.md](interviews.md).

- `interview_guides`: one per advert (`job_id` is unique): `enabled`,
  `invite_everyone`, `introduction`, `topics` (a list of `{title, lookFor}`),
  `minutes`, `max_questions`.
- `interviews`: one per application (`application_id` is unique), or a general
  one: then `candidate_id`, `field` and `guide_version` are set instead, and a
  check allows one owner only. `status` is
  `invited`, `active`, `finished` or `person`; `end_reason` of a finished one
  is `complete`, `time`, `abandoned` or `technical`, and `finished_at` is set
  exactly while it is finished. `guide` is a copy from the start.
  `seconds_used` and `question_opened_at` are the clock, `turn_token` and
  `turn_alive_at` the claim of the request that is asking the model.
  `terms_version` is the explanation the candidate agreed to.
- `interview_messages`: `position` (unique per interview), `role`
  (`interviewer` or `candidate`), `topic` (index into the guide's topics),
  `follow_up` and `body`.
- `interview_answer_signals`: at most one per answer (`message_id` is unique):
  `open_seconds` by the server's clock, `first_text_seconds`,
  `pasted_characters` and `times_away` as the browser claimed. Null is "not
  recorded". See [interview-signals.md](interview-signals.md).
- `interview_recordings`: spoken answers until they are sent, and the sound the
  candidate agreed to keep. See [spoken-interviews.md](spoken-interviews.md).
- `general_interview_guides`: `field` and `version` (unique together),
  `enabled`, `topics`, `minutes`, `max_questions`, `created_by_id`. See
  [general-interviews.md](general-interviews.md).
- `general_interview_attempts`: when somebody last started one, by `user_id`
  and `field`.
- `application_general_interviews`: `application_id` and `field`. It names no
  interview: the team reads the latest one.
- `practice_interviews`: that somebody practised, for the limit per month: `user_id`,
  `counts` (false once a model failed in it), `requests` (how often it asked the
  models) and `created_at`. Never what was asked or answered. Deleted after the
  month. See [practice-interviews.md](practice-interviews.md).
- `interview_scorecards`: at most one per interview, see
  [scorecards.md](scorecards.md). `topics` is a list of `{title, score, gap,
reason, quotes}`, null until there is one. `interview_finished_at` is the
  end of the interview it is about; when `interviews.finished_at` is another,
  it is out of date. `run_token` and `run_alive_at` are the claim of who is
  asking the model, `tries`, `tries_for`, `next_try_at` and `problem` the
  record of what failed. `released_at` and `released_by_id` say since when the
  candidate can read it although nothing is decided.
- `interview_score_corrections`: a person's `score` for a `topic` (unique per
  scorecard and `company_id`), null for "not enough to say", with `reason`, `corrected_by_id`
  and `corrected_at`.
- `look_again_requests`: at most one per interview (unique, deleted with it), see
  [look-again.md](look-again.md). `reason`, `asked_at`, `due_at`; `about_scored_at`,
  `scores_before` and `judged_by` as things were when the candidate asked;
  `reminded_at`, `late_told_at`; `answer`, `changed`, `answered_at`,
  `answered_by_id`, `answered_by_judge`.

## Skill tests

See [skill-tests.md](skill-tests.md).

- `skill_tests`: one per skill, matched by the slug of its tag (`slug` is
  unique, no reference): `name`, `enabled`, `question_count`, `minutes`,
  `pass_percent`.
- `skill_test_questions`: `prompt`, `options` (a list of `{text, right}`),
  `retired_at`. Never deleted.
- `skill_test_attempts`: one per try: `status` (`running`, `passed`, `failed`,
  `interrupted`), `ends_at`, `question_ids`, `needed`, `correct`,
  `valid_until`, `shown_at` (for passed ones only, by a check). `questions` and
  `answers` only while it runs.

## Coding exercises

See [coding-exercises.md](coding-exercises.md).

- `coding_exercises`: the exercise of an advert, one at most, with visible and
  hidden tests.
- `coding_attempts`: one per application, with a copy of the exercise, the clock
  and the last code.
- `coding_runs`: every run with its code and results; `hidden_results` is for
  the team only.

## Video answers

See [video-answers.md](video-answers.md).

- `video_question_sets`: the questions of an advert, one row each.
- `video_requests`: an applicant who was asked, one per application, with a copy
  of the questions.
- `video_answers`: one per question, a text or a file, and uploads on their way.

## Deleting an account

Foreign keys decide most of it: a deleted user's profile, skills, experience,
education, links, preferences, waiting suggestions, consent to and vectors for
matching by meaning, talent pool entry, contact
requests, identity checks, skill test attempts, general interviews, saved jobs, alerts, tokens, memberships and ratings
are deleted with the row (`CASCADE`), while adverts, notes, history and audit
entries keep their row with a null user (`SET NULL`).

Applications are anonymised by `deleteAccount` in
`app/services/account_deletion.ts` before the user row goes; their interviews
and coding attempts are deleted with everything in them: scorecards,
corrections and requests to look again, signals, recordings and runs, and so are video requests with their answers. The
files go after the commit.
Background jobs about the user go as well.

What else happens:

- Talks of a candidate are deleted, and colleagues who are booked get a
  cancellation without a name. When an employer goes, their talks go on with the
  others or are cancelled.
- Forms about talks with a candidate are deleted. When a colleague goes, their drafts
  are deleted and sent forms stay without a name.
- Offers are deleted, except those that were accepted: they stay with the
  company, with the name and the terms, for ten years at most.
- Hours a company has approved stay, with title, dates, rates and sums but
  without notes, reasons or a link to the account; weeks that are not approved
  are deleted, see [contractors.md](contractors.md#a-deleted-account).
- Invoices stay with the name printed on them and lose the link to the account;
  billing details and the payout account go. Deleting is refused while money is
  on its way.
- Places in projects are deleted; a line without a name stays when somebody had
  a place.
- Referral links go with the account that made them, open rewards end and paid
  ones stay without a name. An applicant's referral stays only as a number for
  the one who sent the link, or as a reward if they were hired.
- What a company told the candidate with a rejection is deleted, and so is what is at the
  bells of companies about the applications, offers, talks and contact requests.
- When the last person of a company goes, its subscription ends at once and the customer
  is deleted at the provider.
- The webhooks of the companies get `application.erased`, so that copies in
  other systems can be deleted. Messages that were posted in Slack or Teams stay there. Tokens the user made stop and keep their row.

It also deletes tags that only the skills of this user had, and has the
identity provider delete its sessions.
