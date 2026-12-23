import type { InterviewGuideCopy } from '#domain/interview'
import type { FormContent, KitTopic } from '#domain/interview_kit'
import { LEVELS, RECOMMENDATIONS } from '#domain/interview_kit'
import type { ExerciseCopy } from '#domain/coding'
import { NOT_ENOUGH, SCORE_MEANINGS, type Score, type TopicScore } from '#domain/scorecard'
import { file, leaveOut, made, sql, type Entry } from '#services/data_export/entry'

/**
 * Every table of the database, and what of it somebody gets who downloads
 * their data. A test reads the tables and the columns from the database and
 * fails for one that nobody has decided about, so a migration needs a line
 * here. docs/data-export.md says how to write one.
 *
 * The order is that of the alphabet.
 */

/* --------------------------------------------- reasons that come up often */

const COLLEAGUE = leaveOut('Somebody at a company. What they did is here, and not who it was.')
const NUMBER = leaveOut('A number of ours that leads to something named here in words.')
const WORKINGS = leaveOut('How the app does its work: tries, claims, reminders to others.')
const SECRET = leaveOut('Opens something, or proves who somebody is.')
const AT_PROVIDER = leaveOut('A number at a provider, by which its data could be asked for.')
const WHICH_MODEL = leaveOut('Which AI model it was is a setting of the site or the company.')
const FILE_KEY = leaveOut('Where the file is on the server.')

const COMPANY = leaveOut('About a company and how it works, not about an applicant.')
const ADVERT = leaveOut('Part of an advert. What an applicant got of it is with the application.')
const SITE = leaveOut('A setting or a record of this site, about nobody.')
const MONEY_WAY = leaveOut(
  'How money moved, by numbers and sums and without a name. The invoice says the same in words.'
)

/* ------------------------------------------------- names instead of numbers */

const titleOf = (job: string) => `(select j.title from jobs j where j.id = ${job})`
const companyOf = (job: string) =>
  `(select c.name from jobs j join companies c on c.id = j.company_id where j.id = ${job})`
const nameOf = (company: string) => `(select c.name from companies c where c.id = ${company})`
const jobOf = (application: string) =>
  `(select a.job_id from applications a where a.id = ${application})`

/** For what hangs on an application and stands in a file of its own. */
const ABOUT_THE_APPLICATION = {
  application: 't.application_id',
  advert: titleOf(jobOf('t.application_id')),
  company: companyOf(jobOf('t.application_id')),
}

/** Money is stored in hundredths. */
const money = (as: string, column: string) => sql(as, `round(t.${column} / 100.0, 2)`)

const CLOSED = `('hired', 'rejected', 'withdrawn')`

/** An exercise and its code are hidden while the clock stands still, and here while it runs at all. */
const EXERCISE_OVER = (attempt: string) =>
  `(${attempt}.status in ('finished', 'declined') or exists (
     select 1 from applications a where a.id = ${attempt}.application_id and a.status in ${CLOSED}))`

/**
 * docs/look-again.md: while an application is open, a scorecard is the working
 * paper of the company, and the candidate learns nothing of it, also not that
 * there is one. A general interview has no company of its own, so there it is
 * every open application that shows the interview.
 */
const SCORES_SHOWN = (interview: string, released: string) =>
  `exists (
     select 1 from interviews i left join applications a on a.id = i.application_id
     where i.id = ${interview} and i.status = 'finished' and (
       ${released} or a.status in ${CLOSED} or (i.candidate_id is not null and not exists (
         select 1 from application_general_interviews g
         join applications o on o.id = g.application_id
         where g.field = i.field and o.candidate_id = i.candidate_id
           and o.status not in ${CLOSED}))))`

/* ---------------------------------------------------- parts of stored JSON */

/** What a good answer shows was written for the team. */
const guideOf = ({ introduction, topics, minutes, maxQuestions }: InterviewGuideCopy) => ({
  introduction,
  topics: topics.map((topic) => topic.title),
  minutes,
  max_questions: maxQuestions,
})

const scoresOf = (topics: TopicScore[]) =>
  topics.map(({ title, score, gap, reason, quotes }, index) => ({
    topic: index + 1,
    title,
    score,
    meaning: score === null ? NOT_ENOUGH : SCORE_MEANINGS[score as Score],
    why_no_score: gap,
    reason,
    quotes,
  }))

/** The numbers of rows and tags in a stored copy mean nothing to anybody else. */
const withoutNumbers = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutNumbers)
  if (value === null || typeof value !== 'object') return value
  const kept = Object.entries(value).filter(([key]) => !['id', 'tagId', 'slug'].includes(key))
  return Object.fromEntries(kept.map(([key, part]) => [key, withoutNumbers(part)]))
}

const topicTitles = (topics: KitTopic[]) => topics.map((topic) => topic.title)

/** In the order of the topics, which are on the same form. */
const formOf = ({ answers, recommendation, reason }: FormContent) => ({
  answers: answers.map(({ level, note }) => ({ level: level && LEVELS[level], note })),
  recommendation: recommendation && RECOMMENDATIONS[recommendation],
  reason,
})

/** A level or a recommendation; no key is in both. */
const wordsFor = (value: string) =>
  (({ ...LEVELS, ...RECOMMENDATIONS }) as Record<string, string>)[value] ?? value

const fromOne = (index: number) => index + 1

/* ---------------------------------------------------------------- the list */

export const TABLES: Record<string, Entry> = {
  adonis_schema: SITE,
  adonis_schema_versions: SITE,
  api_tokens: COMPANY,

  application_answers: {
    file: 'applications',
    list: 'answers',
    within: { table: 'applications', by: 'application_id' },
    columns: {
      question_id: sql(
        'question',
        '(select q.prompt from screening_questions q where q.id = t.question_id)'
      ),
      answer: 'answer',
    },
  },

  application_general_interviews: {
    file: 'applications',
    list: 'general_interviews_shown',
    within: { table: 'applications', by: 'application_id' },
    columns: { field: 'field', created_at: 'since' },
  },

  application_notes: {
    file: 'written',
    list: 'notes',
    within: { table: 'applications', by: 'application_id' },
    also: ABOUT_THE_APPLICATION,
    columns: { author_id: COLLEAGUE, body: 'text', created_at: 'written_at' },
  },

  application_ratings: {
    file: 'written',
    list: 'ratings',
    within: { table: 'applications', by: 'application_id' },
    also: ABOUT_THE_APPLICATION,
    columns: {
      user_id: COLLEAGUE,
      score: 'stars_of_5',
      created_at: 'given_at',
      updated_at: 'changed_at',
    },
  },

  application_rejections: {
    file: 'applications',
    list: 'what_you_were_told_with_a_rejection',
    within: { table: 'applications', by: 'application_id' },
    columns: {
      status_change_id: NUMBER,
      reason: 'reason',
      message: 'text',
      created_at: 'sent_at',
    },
  },

  application_status_changes: {
    file: 'applications',
    list: 'steps',
    within: { table: 'applications', by: 'application_id' },
    only: {
      sql: `t.to_status <> 'reviewing'`,
      because:
        'A step of the company for itself. The page of the application leaves it out as well.',
    },
    columns: {
      from_status: leaveOut('The step before is in the line before.'),
      to_status: 'step',
      changed_by_id: COLLEAGUE,
      created_at: 'at',
    },
  },

  applications: {
    file: 'applications',
    list: 'applications',
    user: 'candidate_id',
    also: { number: 't.id', advert: titleOf('t.job_id'), company: companyOf('t.job_id') },
    columns: {
      job_id: NUMBER,
      candidate_name: 'name',
      candidate_email: 'email',
      candidate_phone: 'phone',
      candidate_headline: 'headline',
      cover_letter: 'cover_letter',
      cv_path: file('cv', 'application_cv'),
      cv_name: 'cv_name',
      status: 'status',
      created_at: 'sent_at',
      updated_at: 'changed_at',
      withdrawn_at: 'withdrawn_at',
      anonymised_at: leaveOut('Set when the account is deleted, and then there is no archive.'),
      profile_snapshot: made('profile_as_sent', withoutNumbers),
      preferences: 'work_preferences_as_sent',
      fetchable: 'company_may_copy_it_into_its_own_system',
      source: 'came_from',
    },
  },

  audit_logs: {
    file: 'account',
    list: 'log',
    user: 'actor_id',
    columns: {
      actor_email: leaveOut('Your own address, which is on top.'),
      actor_role: leaveOut('Your own role, which is on top.'),
      company_id: leaveOut('Candidates do nothing for a company.'),
      action: 'what_you_did',
      subject_type: NUMBER,
      subject_id: NUMBER,
      meta: 'details',
      ip: 'ip_address',
      created_at: 'at',
    },
  },

  background_jobs: leaveOut(
    'Work that waits, such as an email: numbers of what it is about, deleted a day after it is done.'
  ),
  billing_accounts: COMPANY,
  billing_events: COMPANY,
  billing_mock_objects: SITE,

  billing_profiles: {
    file: 'work',
    list: 'details_for_invoices',
    one: true,
    user: 'user_id',
    columns: {
      company_id: leaveOut('Empty for a person.'),
      details: 'text',
      created_at: 'entered_at',
      updated_at: 'changed_at',
    },
  },

  candidate_educations: {
    file: 'profile',
    list: 'education',
    user: 'user_id',
    columns: {
      school: 'school',
      degree: 'degree',
      field: 'field',
      start_year: 'from',
      end_year: 'to',
      source: 'entered_by',
      created_at: 'entered_at',
      updated_at: 'changed_at',
    },
  },

  candidate_experiences: {
    file: 'profile',
    list: 'experience',
    user: 'user_id',
    columns: {
      title: 'title',
      company: 'company',
      location: 'location',
      start_month: 'from',
      end_month: 'to',
      description: 'description',
      source: 'entered_by',
      created_at: 'entered_at',
      updated_at: 'changed_at',
    },
  },

  candidate_links: {
    file: 'profile',
    list: 'links',
    user: 'user_id',
    columns: {
      url: 'address',
      github_id: 'github_account_number',
      confirmed_at: 'confirmed_at',
      created_at: 'entered_at',
      updated_at: 'changed_at',
    },
  },

  candidate_preferences: {
    file: 'profile',
    list: 'work_preferences',
    one: true,
    user: 'user_id',
    columns: {
      open_to_work: 'open_to_work',
      available_from: 'available_from',
      hours_per_week: 'hours_per_week',
      min_pay: 'minimum_pay',
      min_pay_currency: 'minimum_pay_currency',
      min_pay_period: 'minimum_pay_per',
      share_min_pay: 'minimum_pay_is_shared',
      employment_types: 'employment_types',
      remote_policies: 'remote',
      time_zone: 'time_zone',
      work_permits: 'work_permits',
      created_at: 'entered_at',
      updated_at: 'changed_at',
    },
  },

  candidate_profiles: {
    file: 'profile',
    list: 'profile',
    one: true,
    user: 'user_id',
    columns: {
      headline: 'headline',
      location: 'location',
      phone: 'phone',
      summary: 'about_you',
      cv_path: file('cv', 'profile_cv'),
      cv_name: 'cv_name',
      cv_size: 'cv_bytes',
      cv_uploaded_at: 'cv_uploaded_at',
      created_at: 'entered_at',
      updated_at: 'changed_at',
    },
  },

  candidate_skills: {
    file: 'profile',
    list: 'skills',
    user: 'user_id',
    columns: {
      tag_id: NUMBER,
      name: 'name',
      level: 'level_of_4',
      years: 'years',
      source: 'entered_by',
      created_at: 'entered_at',
      updated_at: 'changed_at',
    },
  },

  coding_attempts: {
    file: 'applications',
    list: 'coding_exercise',
    one: true,
    within: { table: 'applications', by: 'application_id' },
    columns: {
      invited_by_id: COLLEAGUE,
      status: 'status',
      end_reason: 'ended_because',
      exercise: made(
        'exercise',
        ({ text, languages, starters, visibleTests, minutes }: ExerciseCopy) => ({
          text,
          languages,
          starters,
          example_tests: visibleTests,
          minutes,
        }),
        `case when ${EXERCISE_OVER('t')} then t.exercise end`
      ),
      created_at: 'invited_at',
      expires_at: 'open_until',
      consented_at: 'agreed_at',
      terms_version: 'version_of_the_explanation',
      started_at: 'started_at',
      finished_at: 'finished_at',
      declined_at: 'declined_at',
      seconds_used: 'seconds_used',
      minutes_allowed: 'minutes_you_have',
      break_until: 'break_until',
      break_seconds_used: 'seconds_of_breaks',
      clock_started_at: WORKINGS,
      runs_used: 'times_you_ran_it',
      language: 'language',
      code: sql('code', `case when ${EXERCISE_OVER('t')} then t.code end`),
      updated_at: WORKINGS,
    },
  },

  coding_exercises: ADVERT,

  coding_runs: {
    file: 'applications',
    list: 'runs',
    within: { table: 'coding_attempts', by: 'attempt_id' },
    only: {
      sql: `exists (select 1 from coding_attempts c where c.id = t.attempt_id and ${EXERCISE_OVER('c')})`,
      because: 'While the exercise runs, it is on its own page, which hides it during a break.',
    },
    columns: {
      kind: 'kind',
      status: 'status',
      language: 'language',
      code: 'code',
      visible_results: 'results_of_the_example_tests',
      hidden_results: leaveOut(
        'What came of the hidden tests would tell the next applicant what they are.'
      ),
      tries: WORKINGS,
      started_at: WORKINGS,
      created_at: 'at',
    },
  },

  companies: COMPANY,

  company_invitations: {
    file: 'account',
    list: 'invitations_to_join_a_company',
    // Only for an address that is proven to be theirs.
    where: `exists (select 1 from users u where u.id = :person
              and u.email_verified_at is not null and lower(u.email) = lower(t.email))`,
    knownBy: ['email'],
    columns: {
      company_id: sql('company', nameOf('t.company_id')),
      role: 'role',
      token_hash: SECRET,
      invited_by_id: COLLEAGUE,
      expires_at: 'open_until',
      accepted_at: 'accepted_at',
      created_at: 'sent_at',
    },
  },

  company_llm_connections: COMPANY,
  company_member_adverts: COMPANY,
  company_member_applicants: leaveOut(
    'Which colleague was given which applicant. The privacy page says that companies do this.'
  ),
  company_members: COMPANY,

  contact_requests: {
    file: 'requests',
    list: 'requests',
    user: 'candidate_id',
    also: { number: 't.id' },
    columns: {
      company_id: sql('company', nameOf('t.company_id')),
      job_id: sql('advert', titleOf('t.job_id')),
      requested_by_id: COLLEAGUE,
      kind: 'asks_you_to',
      message: 'message',
      status: 'status',
      created_at: 'sent_at',
      expires_at: 'open_until',
      answered_at: 'answered_at',
      shared_name: 'name_you_shared',
      shared_email: 'email_you_shared',
      shared_phone: 'phone_you_shared',
      shared_cv_path: file('cv_you_shared', 'shared_cv'),
      shared_cv_name: 'name_of_that_cv',
      application_id: 'became_application',
      updated_at: 'changed_at',
    },
  },

  cv_imports: {
    file: 'profile',
    list: 'suggestions_waiting_for_you',
    user: 'user_id',
    columns: {
      source: 'from',
      status: 'status',
      error: 'what_went_wrong',
      retryable: WORKINGS,
      suggestions: 'suggestions',
      cut: 'only_the_first_part_was_read',
      created_at: 'asked_at',
      updated_at: 'changed_at',
    },
  },

  data_exports: {
    file: 'account',
    list: 'downloads_of_your_data',
    user: 'user_id',
    columns: {
      status: 'status',
      file_key: FILE_KEY,
      size: 'bytes',
      asked_at: 'asked_at',
      ready_at: 'ready_at',
      expires_at: 'deleted_at',
    },
  },

  engagement_rates: {
    file: 'work',
    list: 'rates',
    within: { table: 'engagements', by: 'engagement_id' },
    columns: {
      starts_on: 'from',
      rate: money('per_hour', 'rate'),
      created_by_id: COLLEAGUE,
      created_at: 'entered_at',
    },
  },

  engagements: {
    file: 'work',
    list: 'engagements',
    user: 'contractor_id',
    also: { number: 't.id', company: nameOf('t.company_id') },
    columns: {
      company_id: NUMBER,
      application_id: 'application',
      offer_id: NUMBER,
      title: 'title',
      currency: 'currency',
      weekly_limit_minutes: 'minutes_a_week_at_most',
      starts_on: 'from',
      ends_on: 'to',
      time_zone: 'time_zone',
      reminded_for: WORKINGS,
      created_by_id: COLLEAGUE,
      created_at: 'started_at',
      updated_at: 'changed_at',
    },
  },

  general_interview_attempts: {
    file: 'interviews',
    list: 'last_start_of_a_general_interview',
    user: 'user_id',
    columns: { field: 'field', last_started_at: 'at' },
  },

  general_interview_guides: SITE,
  house_mail_mutes: leaveOut('Only admins have these.'),
  identity_redactions: leaveOut(
    'Checks of deleted accounts that a provider still has to delete, without a link to anybody.'
  ),

  identity_verifications: {
    file: 'account',
    list: 'identity_checks',
    user: 'user_id',
    columns: {
      provider: 'made_by',
      reference: AT_PROVIDER,
      provider_session_id: AT_PROVIDER,
      status: 'status',
      reason: 'why_it_failed',
      name_match: 'name_on_the_document_and_here',
      verified_at: 'confirmed_at',
      created_at: 'started_at',
      updated_at: 'changed_at',
    },
  },

  interview_answer_signals: {
    file: 'interviews',
    list: 'how_it_was_written',
    one: true,
    within: { table: 'interview_messages', by: 'message_id' },
    columns: {
      open_seconds: 'seconds_the_question_was_open',
      first_text_seconds: 'seconds_until_the_first_text',
      pasted_characters: 'pasted_characters',
      times_away: 'times_the_page_was_in_the_background',
      created_at: leaveOut('The same as that of the answer.'),
    },
  },

  interview_form_corrections: {
    file: 'written',
    list: 'corrections',
    within: { table: 'interview_forms', by: 'form_id' },
    columns: {
      topic: made('topic', fromOne),
      value: made('is_now', wordsFor),
      reason: 'reason',
      created_at: 'written_at',
    },
  },

  interview_form_readers: leaveOut('Which colleagues read the forms about an applicant.'),

  interview_forms: {
    file: 'written',
    list: 'forms_about_talks',
    within: { table: 'applications', by: 'application_id' },
    also: ABOUT_THE_APPLICATION,
    only: {
      sql: 't.sent_at is not null',
      because: 'A form that is not sent is a draft, and not even the team knows that it is there.',
    },
    columns: {
      author_id: COLLEAGUE,
      topics: made('topics', topicTitles),
      content: made('content', formOf),
      version: WORKINGS,
      saved_from: WORKINGS,
      sent_at: 'sent_at',
      created_at: 'begun_at',
      updated_at: WORKINGS,
    },
  },

  interview_guides: ADVERT,
  interview_kits: ADVERT,
  interview_limit_notices: COMPANY,

  interview_messages: {
    file: 'interviews',
    list: 'questions_and_answers',
    within: { table: 'interviews', by: 'interview_id' },
    columns: {
      position: WORKINGS,
      role: 'by',
      topic: made('topic', fromOne),
      follow_up: 'follow_up',
      body: 'text',
      created_at: 'at',
    },
  },

  interview_recordings: {
    file: 'interviews',
    list: 'recordings',
    within: { table: 'interviews', by: 'interview_id' },
    columns: {
      position: WORKINGS,
      file_key: file('sound', 'recording'),
      container: 'format',
      size: 'bytes',
      seconds: 'seconds',
      keep: 'you_let_the_company_listen',
      transcript: 'written_down_as',
      transcribed_at: 'written_down_at',
      tries: WORKINGS,
      problem: WORKINGS,
      run_token: WORKINGS,
      run_alive_at: WORKINGS,
      created_at: 'recorded_at',
      updated_at: WORKINGS,
    },
  },

  interview_score_corrections: {
    file: 'written',
    list: 'corrected_by_a_person',
    within: { table: 'interview_scorecards', by: 'scorecard_id' },
    only: {
      // Only a general interview can have been corrected by a company that is still deciding.
      sql: `exists (
              select 1 from interview_scorecards s join interviews i on i.id = s.interview_id
              where s.id = t.scorecard_id and (i.application_id is not null or not exists (
                select 1 from applications a join jobs j on j.id = a.job_id
                where a.candidate_id = i.candidate_id and j.company_id = t.company_id
                  and a.status not in ${CLOSED})))`,
      because: 'The company is still deciding about an application.',
    },
    columns: {
      company_id: sql('company', nameOf('t.company_id')),
      topic: made('topic', fromOne),
      score: 'score',
      reason: 'reason',
      corrected_by_id: COLLEAGUE,
      corrected_at: 'at',
    },
  },

  interview_scorecards: {
    file: 'written',
    list: 'suggested_scores',
    within: { table: 'interviews', by: 'interview_id' },
    also: {
      interview: 't.interview_id',
      general_interview: '(select i.field from interviews i where i.id = t.interview_id)',
      advert: titleOf(
        `(select a.job_id from interviews i join applications a on a.id = i.application_id where i.id = t.interview_id)`
      ),
      company: companyOf(
        `(select a.job_id from interviews i join applications a on a.id = i.application_id where i.id = t.interview_id)`
      ),
      suggested_by: `'an AI model'`,
    },
    only: {
      sql: `t.topics is not null and ${SCORES_SHOWN('t.interview_id', 't.released_at is not null')}`,
      because: 'The company has not shown it, and is still deciding. See docs/look-again.md.',
    },
    columns: {
      topics: made('topics', scoresOf),
      interview_finished_at: 'about_the_interview_that_ended_at',
      scored_at: 'at',
      connection_name: WHICH_MODEL,
      model: WHICH_MODEL,
      run_token: WORKINGS,
      run_alive_at: WORKINGS,
      tries: WORKINGS,
      tries_for: WORKINGS,
      next_try_at: WORKINGS,
      problem: WORKINGS,
      created_at: WORKINGS,
      updated_at: WORKINGS,
      released_at: 'shown_to_you_at',
      released_by_id: COLLEAGUE,
    },
  },

  interviews: {
    file: 'interviews',
    list: 'interviews',
    where: `(t.candidate_id = :person or t.application_id in (
               select a.id from applications a where a.candidate_id = :person))`,
    knownBy: ['candidate_id'],
    also: {
      number: 't.id',
      advert: titleOf(jobOf('t.application_id')),
      company: companyOf(jobOf('t.application_id')),
    },
    columns: {
      application_id: 'application',
      field: 'general_interview',
      guide_version: leaveOut('The interview has its own copy of the guide.'),
      invited_by_id: COLLEAGUE,
      status: 'status',
      end_reason: 'ended_because',
      guide: made('guide', guideOf),
      created_at: 'invited_at',
      expires_at: 'open_until',
      consented_at: 'agreed_at',
      terms_version: 'version_of_the_explanation',
      started_at: 'started_at',
      finished_at: 'finished_at',
      seconds_used: 'seconds_used',
      minutes_allowed: 'minutes_you_have',
      person_requested_at: 'asked_for_a_person_at',
      person_answer: 'answer_to_that',
      person_answered_at: 'answered_at',
      person_reminded_at: WORKINGS,
      question_opened_at: WORKINGS,
      turn_token: WORKINGS,
      turn_alive_at: WORKINGS,
      turns_tried: WORKINGS,
      bad_verdicts: WORKINGS,
      connection_name: WHICH_MODEL,
      model: WHICH_MODEL,
      updated_at: WORKINGS,
    },
  },

  invoice_counters: COMPANY,

  invoice_lines: {
    file: 'work',
    list: 'lines',
    within: { table: 'invoices', by: 'invoice_id' },
    columns: {
      position: WORKINGS,
      timesheet_id: NUMBER,
      description: 'text',
      minutes: 'minutes',
      rate: money('per_hour', 'rate'),
      amount: money('amount', 'amount'),
    },
  },

  invoice_payments: MONEY_WAY,
  invoiced_weeks: MONEY_WAY,

  invoices: {
    file: 'work',
    list: 'invoices',
    user: 'contractor_id',
    columns: {
      company_id: NUMBER,
      engagement_id: 'engagement',
      issued_by_id: COLLEAGUE,
      test: 'only_a_test',
      number: leaveOut('Part of the label.'),
      label: 'label',
      credits_id: sql('takes_back', '(select o.label from invoices o where o.id = t.credits_id)'),
      credit_reason: 'because',
      company_name: 'company',
      company_details: 'details_of_the_company',
      contractor_name: 'name',
      contractor_details: 'your_details',
      title: 'title',
      currency: 'currency',
      subtotal: money('subtotal', 'subtotal'),
      fee: money('fee', 'fee'),
      total: money('total', 'total'),
      fee_basis_points: leaveOut('The fee is there as a sum.'),
      issued_at: 'issued_at',
      status: 'status',
      paid_at: 'paid_at',
      paid_how: 'paid_through',
      held_at: 'on_hold_since',
    },
  },

  job_alerts: {
    file: 'alerts',
    list: 'alerts',
    user: 'user_id',
    columns: {
      name: 'name',
      query: 'search',
      frequency: 'how_often',
      unsubscribe_token: SECRET,
      last_sent_at: 'last_sent_at',
      created_at: 'made_at',
    },
  },

  job_reports: {
    file: 'account',
    list: 'adverts_you_reported',
    user: 'reporter_id',
    columns: {
      job_id: sql('advert', titleOf('t.job_id')),
      reason: 'reason',
      details: 'text',
      status: leaveOut('What became of a report is about the company.'),
      resolved_by_id: COLLEAGUE,
      resolved_at: leaveOut('What became of a report is about the company.'),
      created_at: 'at',
    },
  },

  job_tags: ADVERT,
  job_vectors: ADVERT,
  jobs: ADVERT,
  ledger_entries: MONEY_WAY,
  ledger_transactions: MONEY_WAY,
  llm_assignments: SITE,
  llm_budget_notices: COMPANY,
  llm_budgets: COMPANY,
  llm_calls: leaveOut('What asking a model cost, by company and purpose, and about nobody.'),
  llm_connections: SITE,

  look_again_requests: {
    file: 'interviews',
    list: 'you_asked_to_look_again',
    one: true,
    within: { table: 'interviews', by: 'interview_id' },
    columns: {
      reason: 'your_reason',
      asked_at: 'asked_at',
      due_at: 'answer_due_at',
      about_scored_at: WORKINGS,
      scores_before: sql(
        'scores_at_that_time',
        `case when ${SCORES_SHOWN(
          't.interview_id',
          `exists (select 1 from interview_scorecards s
                   where s.interview_id = t.interview_id and s.released_at is not null)`
        )} then t.scores_before end`
      ),
      judged_by: COLLEAGUE,
      reminded_at: WORKINGS,
      late_told_at: WORKINGS,
      answer: 'answer',
      changed: 'a_score_was_changed',
      answered_at: 'answered_at',
      answered_by_id: COLLEAGUE,
      answered_by_judge: 'answered_by_somebody_who_had_judged_before',
    },
  },

  meaning_consents: {
    file: 'profile',
    list: 'agreed_to_matching_by_meaning',
    one: true,
    user: 'user_id',
    columns: { terms: 'version_of_the_explanation', agreed_at: 'at' },
  },

  meaning_spaces: SITE,

  notification_settings: {
    file: 'account',
    list: 'settings_for_emails',
    one: true,
    user: 'user_id',
    columns: {
      choices: 'not_at_once',
      time_zone: 'time_zone',
      summary_at: 'last_summary_at',
      created_at: 'chosen_at',
      updated_at: 'changed_at',
    },
  },

  notifications: {
    file: 'account',
    list: 'news_at_your_bell',
    user: 'user_id',
    columns: {
      company_id: leaveOut('Only for news about work for a company.'),
      mail: 'about',
      data: NUMBER,
      path: 'leads_to',
      reference: WORKINGS,
      in_summary: 'waits_for_the_summary',
      read_at: 'read_at',
      created_at: 'at',
    },
  },

  offer_signings: {
    file: 'applications',
    list: 'signing',
    one: true,
    within: { table: 'offers', by: 'offer_id' },
    columns: {
      provider: 'through',
      reference: AT_PROVIDER,
      session_id: AT_PROVIDER,
      status: 'status',
      created_at: 'started_at',
      updated_at: 'changed_at',
    },
  },

  offer_templates: COMPANY,

  offers: {
    file: 'applications',
    list: 'offers',
    within: { table: 'applications', by: 'application_id' },
    only: {
      sql: `t.status <> 'draft'`,
      because: 'A draft promises nothing, and the company may never send it.',
    },
    columns: {
      version: 'version',
      status: 'status',
      role: 'role',
      kind: 'kind',
      pay_cents: money('pay', 'pay_cents'),
      pay_currency: 'pay_currency',
      pay_period: 'pay_per',
      hours_per_week: 'hours_per_week',
      start_date: 'from',
      end_date: 'to',
      valid_until: 'valid_until',
      body: leaveOut('The text before names were filled in. The document has it as it was sent.'),
      created_by_id: COLLEAGUE,
      sent_by_id: COLLEAGUE,
      // To the letter, or the hash would not fit it any more. It names who sent
      // it, as the offer itself does.
      record: 'document',
      record_hash: 'sha256_of_the_document',
      signing: 'accepted_through',
      sent_at: 'sent_at',
      expires_at: 'open_until',
      reminded_at: 'reminded_at',
      accepted_at: 'accepted_at',
      signed_name: 'name_you_signed_with',
      ended_at: 'ended_at',
      withdrawn_because: 'withdrawn_because',
      decline_reason: 'why_you_declined',
      created_at: WORKINGS,
      updated_at: WORKINGS,
    },
  },

  payment_events: MONEY_WAY,
  payment_mock_objects: SITE,
  payment_reversals: MONEY_WAY,

  payout_accounts: {
    file: 'work',
    list: 'accounts_for_payouts',
    user: 'user_id',
    columns: {
      provider: 'at',
      test: 'only_a_test',
      reference: AT_PROVIDER,
      country: 'country',
      account_id: AT_PROVIDER,
      status: 'status',
      created_at: 'made_at',
      updated_at: 'changed_at',
    },
  },

  payouts: {
    file: 'work',
    list: 'payouts',
    within: { table: 'invoices', by: 'invoice_id' },
    columns: {
      payment_id: NUMBER,
      reference: AT_PROVIDER,
      status: 'status',
      problem: 'waits_because_of',
      account_id: AT_PROVIDER,
      transfer_id: AT_PROVIDER,
      amount: money('amount', 'amount'),
      currency: 'currency',
      reversed: money('taken_back', 'reversed'),
      sent_at: 'sent_at',
      created_at: 'made_at',
      updated_at: 'changed_at',
    },
  },

  practice_interviews: {
    file: 'interviews',
    list: 'practice_interviews',
    user: 'user_id',
    columns: {
      counts: 'counts_towards_the_limit',
      requests: 'times_the_model_was_asked',
      created_at: 'at',
    },
  },

  profile_vectors: {
    file: 'profile',
    list: 'numbers_for_matching_by_meaning',
    user: 'user_id',
    columns: {
      space_id: WHICH_MODEL,
      text_hash: WORKINGS,
      state: 'status',
      embedding: 'numbers',
      updated_at: 'changed_at',
    },
  },

  project_adverts: COMPANY,

  project_events: [
    {
      file: 'projects',
      list: 'steps',
      within: { table: 'project_people', by: 'person_id' },
      only: {
        sql: `t.kind <> 'moved'`,
        because: 'Moves on the waiting list are in the file with what companies wrote.',
      },
      columns: {
        project_id: NUMBER,
        actor_id: COLLEAGUE,
        kind: 'step',
        from_position: leaveOut('Empty for these.'),
        to_position: leaveOut('Empty for these.'),
        reason: 'reason',
        created_at: 'at',
      },
    },
    {
      file: 'written',
      list: 'moves_on_a_waiting_list',
      within: { table: 'project_people', by: 'person_id' },
      only: { sql: `t.kind = 'moved'`, because: 'All others are with the project.' },
      also: {
        project: '(select p.title from projects p where p.id = t.project_id)',
        company: nameOf('(select p.company_id from projects p where p.id = t.project_id)'),
      },
      columns: {
        project_id: NUMBER,
        actor_id: COLLEAGUE,
        kind: leaveOut('Always the same.'),
        from_position: leaveOut('A position says how many others wait.'),
        to_position: leaveOut('A position says how many others wait.'),
        reason: 'reason',
        created_at: 'at',
      },
    },
  ],

  project_people: {
    file: 'projects',
    list: 'projects',
    user: 'candidate_id',
    columns: {
      project_id: sql('project', '(select p.title from projects p where p.id = t.project_id)'),
      application_id: 'application',
      contact_request_id: 'request',
      status: 'status',
      starts_on: 'you_start_on',
      expires_at: 'answer_until',
      offers: 'times_offered',
      unanswered: 'times_not_answered',
      position: leaveOut('A position says how many others wait. The page does not show it either.'),
      offered_by_id: COLLEAGUE,
      created_at: 'first_offered_at',
      updated_at: 'changed_at',
    },
    also: {
      company: nameOf('(select p.company_id from projects p where p.id = t.project_id)'),
      client: '(select p.client from projects p where p.id = t.project_id)',
      from: '(select p.starts_on from projects p where p.id = t.project_id)',
      to: '(select p.ends_on from projects p where p.id = t.project_id)',
    },
  },

  projects: COMPANY,
  rate_limits: leaveOut('Counters against misuse, which run out within a day.'),

  referral_links: {
    file: 'referrals',
    list: 'links',
    user: 'user_id',
    // The same as on the page of the links: how many applied, and rewards
    // without a day or anything else that would say about whom they are.
    also: {
      advert: titleOf('t.job_id'),
      company: companyOf('t.job_id'),
      people_who_applied: '(select count(*) from referrals r where r.link_id = t.id)',
      rewards: `(select coalesce(json_agg(json_build_object(
                    'amount', r.amount, 'currency', r.currency, 'status', r.status)
                    order by r.status, r.currency, r.amount), '[]')
                 from referrals r where r.link_id = t.id and r.status <> 'applied')`,
    },
    columns: { code: 'code_in_the_link', job_id: NUMBER, created_at: 'made_at' },
  },

  referral_offers: ADVERT,

  referrals: {
    file: 'applications',
    list: 'came_through_a_referral_link',
    one: true,
    within: { table: 'applications', by: 'application_id' },
    columns: {
      link_id: leaveOut('Whose link it was is about that person.'),
      amount: 'reward_for_the_sender',
      currency: 'currency',
      stay_days: 'if_you_stay_days',
      // An ended reward without a link means that the sender has gone, and not that the applicant has.
      status: sql(
        'company_says_you_were_still_there',
        `case when t.status in ('due', 'paid') then true
              when t.status = 'not_due' and t.link_id is not null then false end`
      ),
      hired_at: 'hired_at',
      confirm_from: 'asked_from',
      asked_at: WORKINGS,
      answered_at: leaveOut('Also set when the sender deletes their account.'),
      answered_by_id: COLLEAGUE,
      paid_at: leaveOut('Between the company and the sender.'),
      paid_by_id: COLLEAGUE,
      created_at: 'noted_at',
      updated_at: WORKINGS,
    },
  },

  saved_jobs: {
    file: 'saved_jobs',
    list: 'saved_adverts',
    user: 'user_id',
    also: { company: companyOf('t.job_id') },
    columns: { job_id: sql('advert', titleOf('t.job_id')), created_at: 'saved_at' },
  },

  score_check_results: leaveOut('About invented interviews.'),
  score_checks: leaveOut('About invented interviews.'),
  screening_questions: ADVERT,

  skill_test_attempts: {
    file: 'skill_tests',
    list: 'tests',
    user: 'user_id',
    columns: {
      skill_test_id: sql(
        'skill',
        '(select s.name from skill_tests s where s.id = t.skill_test_id)'
      ),
      status: 'status',
      started_at: 'started_at',
      ends_at: 'ends_at',
      finished_at: 'finished_at',
      question_ids: leaveOut(
        'Which questions it were: numbers in the bank that others get as well.'
      ),
      questions: leaveOut('Only there while the test runs, together with the right answers.'),
      answers: 'ticked_so_far',
      needed: 'right_answers_needed',
      correct: 'right_answers',
      valid_until: 'counts_until',
      shown_at: 'shown_to_companies_since',
      break_until: 'break_until',
      break_seconds_used: 'seconds_of_breaks',
      created_at: WORKINGS,
      updated_at: WORKINGS,
    },
  },

  skill_test_questions: SITE,
  skill_tests: SITE,
  tags: leaveOut('Words that adverts and profiles share. The names are with the skills.'),

  talent_company_choices: {
    file: 'profile',
    list: 'companies_you_chose_about',
    user: 'user_id',
    columns: {
      name: 'name',
      key: leaveOut('The name again, in the form in which names are compared.'),
      hidden: 'cannot_find_you',
      created_at: 'chosen_at',
    },
  },

  talent_profiles: {
    file: 'profile',
    list: 'found_by_companies',
    one: true,
    user: 'user_id',
    columns: {
      public_id: leaveOut(
        'Stands for you in front of companies, so that they cannot know you by it.'
      ),
      visible_since: 'since',
      country: 'country',
      show_employers: 'they_see_your_employers',
      show_interviews: 'they_see_that_you_have_a_general_interview',
      hidden_keys: 'hidden_from_companies_named',
      withheld_tag_ids: sql(
        'skills_kept_back',
        "(select coalesce(json_agg(g.name order by g.name), '[]') from tags g where g.id = any(t.withheld_tag_ids))"
      ),
      search_text: 'text_they_search',
      search_vector: leaveOut('The same text, prepared for searching.'),
      created_at: 'first_opened_at',
      updated_at: 'changed_at',
    },
  },

  talent_search_uses: COMPANY,
  talk_people: leaveOut('Colleagues of a company who take part, and when they are busy.'),
  talk_slots: leaveOut(
    'Times a company offered. The booked one is with the talk. One that is gone from the page would say that somebody else took it.'
  ),

  talks: {
    file: 'applications',
    list: 'talks',
    within: { table: 'applications', by: 'application_id' },
    also: {
      from: '(select s.starts_at from talk_slots s where s.id = t.slot_id)',
      to: '(select s.ends_at from talk_slots s where s.id = t.slot_id)',
    },
    columns: {
      status: 'status',
      cancelled_by: 'cancelled_by',
      minutes: 'minutes',
      place_kind: 'how',
      place: sql('where', `case when t.status in ('booked', 'done') then t.place end`),
      message: 'message_to_you',
      uid: leaveOut('The number of the entry in a calendar.'),
      revision: WORKINGS,
      revised_at: WORKINGS,
      team_zone: COMPANY,
      candidate_zone: 'your_time_zone',
      candidate_note: 'what_you_wrote',
      asked_at: 'asked_for_other_times_at',
      reminded_at: WORKINGS,
      created_at: 'offered_at',
      updated_at: 'changed_at',
      slot_id: NUMBER,
    },
  },

  time_choices: {
    file: 'account',
    list: 'more_time_every_time',
    one: true,
    user: 'user_id',
    columns: { more_time: 'choice' },
  },

  timesheet_days: {
    file: 'work',
    list: 'days',
    within: { table: 'timesheets', by: 'timesheet_id' },
    columns: {
      day: 'day',
      minutes: 'minutes',
      note: 'note',
      rate: money('per_hour', 'rate'),
    },
  },

  timesheets: {
    file: 'work',
    list: 'weeks',
    within: { table: 'engagements', by: 'engagement_id' },
    columns: {
      week_starts_on: 'monday',
      correction: 'correction',
      status: 'status',
      version: WORKINGS,
      minutes: 'minutes',
      amount: money('amount', 'amount'),
      weekly_limit_minutes: 'minutes_a_week_at_most',
      correction_reason: 'why_it_was_corrected',
      return_reason: 'why_it_was_sent_back',
      submitted_at: 'submitted_at',
      announced_at: WORKINGS,
      approved_at: 'approved_at',
      approved_by_id: COLLEAGUE,
      created_at: 'begun_at',
      updated_at: 'changed_at',
    },
  },

  user_tokens: {
    file: 'account',
    list: 'links_to_a_new_password',
    user: 'user_id',
    columns: {
      kind: 'for',
      token_hash: SECRET,
      expires_at: 'open_until',
      used_at: 'used_at',
      created_at: 'asked_for_at',
    },
  },

  users: {
    file: 'account',
    list: 'account',
    one: true,
    where: 't.id = :person',
    knownBy: [],
    columns: {
      full_name: 'name',
      email: 'email',
      password: SECRET,
      role: 'role',
      email_verified_at: 'email_confirmed_at',
      created_at: 'member_since',
      updated_at: 'changed_at',
    },
  },

  video_answers: {
    file: 'applications',
    list: 'answers',
    within: { table: 'video_requests', by: 'video_request_id' },
    only: {
      sql: 't.finished_at is not null',
      because: 'A part of a video that is still being sent, or broke off, plays nowhere.',
    },
    columns: {
      position: made('question', fromOne),
      body: 'text',
      file_key: file('video', 'video'),
      container: 'format',
      size: 'bytes',
      received: WORKINGS,
      seconds: 'seconds',
      finished_at: 'answered_at',
      created_at: WORKINGS,
      updated_at: WORKINGS,
    },
  },

  video_question_sets: ADVERT,

  video_requests: {
    file: 'applications',
    list: 'questions_on_video_or_in_writing',
    one: true,
    within: { table: 'applications', by: 'application_id' },
    columns: {
      invited_by_id: COLLEAGUE,
      introduction: 'introduction',
      questions: 'questions',
      expires_at: 'open_until',
      terms_version: 'version_of_the_explanation',
      agreed_at: 'agreed_at',
      takes: 'times_you_began_to_send_a_video',
      sent_at: 'sent_at',
      delete_videos_at: 'videos_deleted_at',
      created_at: 'asked_at',
      updated_at: 'changed_at',
    },
  },

  webhook_deliveries: leaveOut(
    'What a system of a company was told: numbers of applications, kept for 30 days.'
  ),
  webhooks: COMPANY,
}
