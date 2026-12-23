import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import db from '@adonisjs/lucid/services/db'
import { INCLUDES_WHAT_WAS_WRITTEN } from '#domain/data_export'
import type Company from '#models/company'
import type Job from '#models/job'
import type User from '#models/user'
import { storageRoot } from '#services/cv_storage'

/**
 * Somebody with a row in every table that goes into the archive. Two of them
 * get the same, at the same company and advert, and data_export.spec.ts looks
 * for the texts of one in the archive of the other.
 *
 * A new table gets one `put` in fillEverything: `mark()` around every text that
 * has to be in the archive, `hide()` around every text that must not be, and
 * `written()` around what a company wrote about somebody.
 */

const AT = '2026-05-04T08:00:00Z'
const LATER = '2026-05-05T08:00:00Z'
const FAR = '2036-05-04T08:00:00Z'
const DAY = '2026-05-04'

/** Tables that have no created_at. */
const NOT_DATED = [
  'application_answers',
  'data_exports',
  'general_interview_attempts',
  'interview_score_corrections',
  'invoice_lines',
  'invoices',
  'look_again_requests',
  'meaning_consents',
  'profile_vectors',
  'talk_slots',
  'time_choices',
  'timesheet_days',
]

async function put(table: string, row: Record<string, unknown>): Promise<number> {
  const dated = NOT_DATED.includes(table) ? row : { created_at: AT, ...row }
  const [made] = await db.table(table).insert(dated).returning('*')
  return Number(made.id)
}

const json = (value: unknown) => JSON.stringify(value)

/** The texts of one person: those the archive has to have, and those it must not. */
export class Marks {
  readonly inside: string[] = []
  readonly outside: string[] = []
  readonly files = new Map<string, string>()

  constructor(private person: string) {}

  mark = (what: string) => {
    this.inside.push(`${this.person}-in-${what}`)
    return this.inside.at(-1)!
  }

  hide = (what: string) => {
    this.outside.push(`${this.person}-out-${what}`)
    return this.outside.at(-1)!
  }

  /** A stored file with a text of this person in it. Returns its key. */
  file = async (folder: string, ending: string, what: string) => {
    const key = `${folder}/${randomUUID()}.${ending}`
    await mkdir(join(storageRoot(), folder), { recursive: true })
    await writeFile(join(storageRoot(), key), this.mark(what))
    this.files.set(what, key)
    return key
  }
}

/** What both have in common: the company, its advert and what belongs to those. */
export async function sharedStage(company: Company, job: Job, colleague: User) {
  const [second] = await db
    .table('jobs')
    .insert({
      ...(await db.from('jobs').where('id', job.id).select('*').first()),
      id: undefined,
      search_vector: undefined,
      title: 'Second advert',
      slug: 'second-advert',
    })
    .returning('id')
  const test = await put('skill_tests', {
    name: 'Soldering',
    slug: `soldering-${randomUUID().slice(0, 8)}`,
    enabled: true,
    question_count: 5,
    minutes: 10,
    pass_percent: 80,
  })
  const [tag] = await db
    .table('tags')
    .insert({ name: 'Soldering', slug: randomUUID() })
    .returning('id')
  return {
    company,
    job,
    colleague,
    secondJob: second.id as number,
    question: await put('screening_questions', {
      job_id: job.id,
      position: 0,
      prompt: 'Why us?',
      kind: 'text',
      required: true,
    }),
    tag: tag.id as number,
    test,
    space: await put('meaning_spaces', {
      status: 'active',
      connection_name: 'SPACE-CONNECTION',
      kind: 'openai',
      base_url: 'http://model.example',
      model: 'SPACE-MODEL',
      text_version: 1,
    }),
    project: await put('projects', {
      company_id: company.id,
      created_by_id: colleague.id,
      title: 'A new roof',
      description: 'PROJECT-DESCRIPTION',
      client: 'A school',
      places: 2,
      starts_on: DAY,
      skills: json([]),
      revision: 1,
    }),
  }
}

export type Stage = Awaited<ReturnType<typeof sharedStage>>

export async function fillEverything(person: User, stage: Stage, marks: Marks) {
  const { mark, hide, file } = marks
  const { company, job, colleague } = stage
  // One switch decides about what companies wrote, and the tests follow it.
  const written = INCLUDES_WHAT_WAS_WRITTEN ? mark : hide
  const user = person.id
  const by = colleague.id

  /* ------------------------------------------------------------- account */

  await put('audit_logs', {
    actor_id: user,
    actor_email: person.email,
    actor_role: 'candidate',
    action: 'account.export_ask',
    meta: json({ note: mark('audit') }),
    ip: '192.0.2.1',
  })
  await put('company_invitations', {
    company_id: company.id,
    email: person.email,
    role: 'recruiter',
    token_hash: hide('invitation-token'),
    invited_by_id: by,
    expires_at: FAR,
  })
  await put('data_exports', { user_id: user, status: 'waiting', asked_at: AT })
  await put('identity_verifications', {
    user_id: user,
    provider: mark('identity-provider'),
    reference: randomUUID(),
    provider_session_id: hide('identity-session'),
    status: 'verified',
    name_match: 'same',
    verified_at: AT,
    updated_at: AT,
  })
  await put('job_reports', {
    job_id: job.id,
    reporter_id: user,
    reason: 'misleading',
    details: mark('report'),
    status: 'open',
  })
  await put('notification_settings', { user_id: user, choices: json({ [mark('choice')]: 'off' }) })
  await put('notifications', {
    user_id: user,
    mail: 'application_status',
    data: json({ applicationId: 1 }),
    path: `/${mark('notification')}`,
    reference: hide('notification'),
    in_summary: false,
  })
  await put('time_choices', { user_id: user, more_time: 'half' })
  await put('user_tokens', {
    user_id: user,
    kind: 'password_reset',
    token_hash: hide('reset-token'),
    expires_at: FAR,
  })

  /* ------------------------------------------------------------- profile */

  await put('candidate_profiles', {
    user_id: user,
    headline: mark('headline'),
    location: mark('location'),
    phone: mark('phone'),
    summary: mark('summary'),
    cv_path: await file('cvs', 'pdf', 'profile-cv'),
    cv_name: mark('cv-name.pdf'),
    cv_size: 1,
    cv_uploaded_at: AT,
  })
  await put('candidate_educations', {
    user_id: user,
    school: mark('school'),
    degree: mark('degree'),
    field: mark('field'),
    source: 'manual',
  })
  await put('candidate_experiences', {
    user_id: user,
    title: mark('experience'),
    company: mark('employer'),
    location: mark('employer-place'),
    start_month: '2020-01-01',
    description: mark('experience-text'),
    source: 'manual',
  })
  await put('candidate_links', { user_id: user, url: `https://${mark('link')}.example` })
  await put('candidate_preferences', {
    user_id: user,
    open_to_work: true,
    share_min_pay: false,
    min_pay: 12345,
    min_pay_currency: 'EUR',
    min_pay_period: 'year',
    employment_types: json(['full_time']),
    remote_policies: json(['remote']),
    time_zone: mark('zone'),
    work_permits: json([]),
  })
  await put('candidate_skills', {
    user_id: user,
    tag_id: stage.tag,
    name: mark('skill'),
    level: 3,
    source: 'manual',
  })
  await put('cv_imports', {
    user_id: user,
    source: 'cv',
    status: 'ready',
    retryable: false,
    cut: false,
    suggestions: json({ skills: [mark('suggestion')] }),
    updated_at: AT,
  })
  await put('meaning_consents', { user_id: user, terms: 1, agreed_at: AT })
  await put('profile_vectors', {
    space_id: stage.space,
    user_id: user,
    text_hash: hide('hash'),
    state: 'ready',
    embedding: [0.25, 0.5],
    updated_at: AT,
  })
  await put('talent_company_choices', {
    user_id: user,
    name: mark('company-choice'),
    key: hide('choice-key'),
    hidden: true,
  })
  const publicId = randomUUID()
  marks.outside.push(publicId)
  await put('talent_profiles', {
    user_id: user,
    public_id: publicId,
    visible_since: AT,
    country: 'NL',
    show_employers: false,
    show_interviews: true,
    hidden_keys: [mark('hidden-key')],
    withheld_tag_ids: [stage.tag],
    search_text: mark('search-text'),
  })

  /* -------------------------------------------------------- applications */

  const application = await put('applications', {
    job_id: job.id,
    candidate_id: user,
    candidate_name: person.fullName,
    candidate_email: person.email,
    candidate_phone: mark('sent-phone'),
    candidate_headline: mark('sent-headline'),
    cover_letter: mark('letter'),
    cv_path: await file('cvs', 'pdf', 'application-cv'),
    cv_name: mark('sent-cv-name.pdf'),
    status: 'hired',
    profile_snapshot: json({
      skills: [{ id: 1, tagId: 2, slug: hide('slug'), name: mark('sent') }],
    }),
    preferences: json({ timeZone: mark('sent-zone') }),
    fetchable: true,
    source: mark('source'),
  })
  await put('application_answers', {
    application_id: application,
    question_id: stage.question,
    answer: mark('answer'),
  })
  await put('application_general_interviews', { application_id: application, field: 'software' })
  await put('application_notes', {
    application_id: application,
    author_id: by,
    body: written('note'),
  })
  await put('application_ratings', { application_id: application, user_id: by, score: 2 })
  await put('application_status_changes', {
    application_id: application,
    from_status: 'new',
    to_status: 'reviewing',
    changed_by_id: by,
  })
  const step = await put('application_status_changes', {
    application_id: application,
    from_status: 'reviewing',
    to_status: 'rejected',
    changed_by_id: by,
  })
  await put('application_rejections', {
    application_id: application,
    status_change_id: step,
    reason: mark('rejection'),
    message: mark('rejection-text'),
  })
  const attempt = await put('coding_attempts', {
    application_id: application,
    invited_by_id: by,
    status: 'finished',
    exercise: json({
      text: mark('exercise'),
      languages: ['python'],
      starters: { python: '' },
      visibleTests: [{ input: '1', expected: mark('example-test') }],
      hiddenTests: [{ input: '2', expected: hide('hidden-test') }],
      minutes: 30,
    }),
    expires_at: LATER,
    terms_version: 1,
    seconds_used: 60,
    runs_used: 1,
    break_seconds_used: 0,
    language: 'python',
    code: mark('code'),
  })
  await put('coding_runs', {
    attempt_id: attempt,
    kind: 'try',
    status: 'done',
    language: 'python',
    code: mark('run-code'),
    visible_results: json([{ output: mark('run-result') }]),
    hidden_results: json([{ output: hide('hidden-result') }]),
    tries: 1,
  })
  const offer = await put('offers', {
    application_id: application,
    version: 1,
    status: 'accepted',
    role: mark('role'),
    kind: 'employment',
    pay_cents: 500_000,
    pay_currency: 'EUR',
    pay_period: 'month',
    hours_per_week: 32,
    start_date: DAY,
    valid_until: DAY,
    body: hide('offer-template'),
    created_by_id: by,
    sent_by_id: by,
    record: mark('offer'),
    record_hash: mark('offer-hash'),
    signing: 'name',
    sent_at: AT,
    expires_at: LATER,
    accepted_at: AT,
    signed_name: mark('signature'),
  })
  await put('offers', {
    application_id: application,
    status: 'draft',
    role: hide('draft-role'),
    kind: 'employment',
    pay_cents: 1,
    pay_currency: 'EUR',
    pay_period: 'month',
    hours_per_week: 32,
    start_date: DAY,
    valid_until: DAY,
    body: hide('draft'),
  })
  await put('offer_signings', {
    offer_id: offer,
    provider: mark('signing'),
    reference: randomUUID(),
    session_id: hide('signing-session'),
    status: 'done',
  })
  const talk = await put('talks', {
    application_id: application,
    status: 'open',
    minutes: 30,
    place_kind: 'link',
    place: `https://${mark('talk-place')}.example`,
    message: mark('talk-message'),
    uid: randomUUID(),
    revision: 1,
    team_zone: 'Europe/Berlin',
    candidate_note: mark('talk-note'),
  })
  const slot = await put('talk_slots', { talk_id: talk, starts_at: AT, ends_at: LATER })
  // Offered, and not chosen.
  await put('talk_slots', { talk_id: talk, starts_at: '2031-01-01T08:00:00Z', ends_at: FAR })
  marks.outside.push('2031-01-01')
  await db.from('talks').where('id', talk).update({ status: 'booked', slot_id: slot })
  const videos = await put('video_requests', {
    application_id: application,
    invited_by_id: by,
    introduction: mark('video-introduction'),
    questions: json([{ prompt: mark('video-question'), seconds: 60 }]),
    expires_at: LATER,
    takes: 1,
    sent_at: AT,
  })
  await put('video_answers', {
    video_request_id: videos,
    position: 0,
    body: mark('video-text'),
    file_key: await file('videos', 'webm', 'video'),
    container: 'webm',
    size: 1,
    received: 1,
    finished_at: AT,
  })
  await put('video_answers', {
    video_request_id: videos,
    position: 1,
    body: hide('half-a-video'),
    received: 0,
  })

  /* ---------------------------------------------------------- interviews */

  const interview = await put('interviews', {
    application_id: application,
    invited_by_id: by,
    status: 'finished',
    guide: json({
      introduction: mark('introduction'),
      topics: [{ title: mark('topic'), lookFor: hide('look-for') }],
      minutes: 30,
      maxQuestions: 10,
    }),
    expires_at: LATER,
    finished_at: AT,
    seconds_used: 60,
    turns_tried: 0,
    bad_verdicts: 0,
    terms_version: 1,
    connection_name: hide('connection'),
    model: hide('model'),
  })
  await put('interviews', {
    candidate_id: user,
    field: 'software',
    status: 'finished',
    guide: json({ introduction: mark('general'), topics: [], minutes: 30, maxQuestions: 10 }),
    guide_version: 1,
    expires_at: LATER,
    finished_at: AT,
    seconds_used: 60,
    turns_tried: 0,
    bad_verdicts: 0,
    terms_version: 1,
  })
  await put('general_interview_attempts', { user_id: user, field: 'software', last_started_at: AT })
  const message = await put('interview_messages', {
    interview_id: interview,
    position: 0,
    role: 'candidate',
    topic: 0,
    follow_up: false,
    body: mark('said'),
  })
  await put('interview_answer_signals', { message_id: message, pasted_characters: 77 })
  await put('interview_recordings', {
    interview_id: interview,
    position: 0,
    file_key: await file('recordings', 'webm', 'recording'),
    container: 'webm',
    size: 1,
    seconds: 5,
    keep: true,
    transcript: mark('transcript'),
    tries: 1,
    problem: hide('problem'),
  })
  const card = await put('interview_scorecards', {
    interview_id: interview,
    topics: json([
      {
        title: written('score-topic'),
        score: 4,
        gap: null,
        reason: written('score-reason'),
        quotes: [written('score-quote')],
      },
    ]),
    interview_finished_at: AT,
    scored_at: AT,
    connection_name: hide('score-connection'),
    model: hide('score-model'),
    tries: 1,
  })
  await put('interview_score_corrections', {
    scorecard_id: card,
    company_id: company.id,
    topic: 0,
    score: 5,
    reason: written('correction'),
    corrected_by_id: by,
    corrected_at: AT,
  })
  await put('look_again_requests', {
    interview_id: interview,
    reason: mark('look-again'),
    asked_at: AT,
    due_at: LATER,
    about_scored_at: AT,
    scores_before: json([{ score: 4, reason: mark('score-before') }]),
    judged_by: json([{ name: hide('judge') }]),
    answer: mark('look-again-answer'),
    changed: true,
    answered_at: AT,
    answered_by_id: by,
    answered_by_judge: false,
  })
  await put('practice_interviews', { user_id: user, counts: true, requests: 3 })
  const form = await put('interview_forms', {
    application_id: application,
    author_id: by,
    topics: json([
      { title: written('form-topic'), lookFor: hide('form-look-for'), questions: [hide('kit')] },
    ]),
    content: json({
      answers: [{ level: 'clear', note: written('form-note') }],
      recommendation: 'yes',
      reason: written('form-reason'),
    }),
    version: 1,
    sent_at: AT,
  })
  await put('interview_forms', {
    application_id: application,
    topics: json([]),
    content: json({ answers: [], recommendation: null, reason: hide('form-draft') }),
    version: 1,
  })
  await put('interview_form_corrections', {
    form_id: form,
    topic: 0,
    value: 'mostly',
    reason: written('form-correction'),
  })

  /* ----------------------------------------------- requests, tests, work */

  await put('contact_requests', {
    candidate_id: user,
    company_id: company.id,
    job_id: job.id,
    requested_by_id: by,
    kind: 'talk',
    message: mark('request'),
    status: 'accepted',
    expires_at: LATER,
    answered_at: AT,
    shared_name: mark('shared-name'),
    shared_email: `${mark('shared-email')}@example.com`,
    shared_phone: mark('shared-phone'),
    shared_cv_path: await file('cvs', 'pdf', 'shared-cv'),
    shared_cv_name: mark('shared-cv-name.pdf'),
  })
  await put('skill_test_attempts', {
    user_id: user,
    skill_test_id: stage.test,
    status: 'failed',
    started_at: AT,
    ends_at: LATER,
    finished_at: AT,
    question_ids: [987654321],
    answers: json({ first: mark('ticked') }),
    needed: 4,
    correct: 2,
    break_seconds_used: 0,
  })
  marks.outside.push('987654321')
  const place = await put('project_people', {
    project_id: stage.project,
    candidate_id: user,
    status: 'placed',
    offers: 1,
    unanswered: 0,
    offered_by_id: by,
  })
  const event = { project_id: stage.project, person_id: place, actor_id: by }
  await put('project_events', { ...event, kind: 'declined', reason: mark('project-step') })
  await put('project_events', {
    ...event,
    kind: 'moved',
    from_position: 3,
    to_position: 1,
    reason: written('project-move'),
  })
  await put('billing_profiles', { user_id: user, details: mark('billing') })
  const engagement = await put('engagements', {
    company_id: company.id,
    application_id: application,
    contractor_id: user,
    title: mark('engagement'),
    currency: 'EUR',
    weekly_limit_minutes: 600,
    starts_on: DAY,
    time_zone: 'UTC',
    created_by_id: by,
  })
  await put('engagement_rates', { engagement_id: engagement, starts_on: DAY, rate: 4250 })
  const week = await put('timesheets', {
    engagement_id: engagement,
    week_starts_on: DAY,
    correction: 0,
    status: 'returned',
    version: 1,
    minutes: 60,
    correction_reason: mark('week-correction'),
    return_reason: mark('week-returned'),
  })
  await put('timesheet_days', { timesheet_id: week, day: DAY, minutes: 60, note: mark('day') })
  const invoice = {
    company_id: company.id,
    engagement_id: engagement,
    contractor_id: user,
    issued_by_id: by,
    test: false,
    company_name: company.name,
    company_details: 'Main Street 1',
    contractor_name: mark('invoice-name'),
    contractor_details: mark('invoice-details'),
    title: mark('invoice'),
    currency: 'EUR',
    fee: 0,
    fee_basis_points: 0,
    issued_at: AT,
    status: 'open',
  }
  const first = await put('invoices', {
    ...invoice,
    number: user * 2,
    label: mark('label'),
    subtotal: 4250,
    total: 4250,
  })
  await put('invoices', {
    ...invoice,
    number: user * 2 + 1,
    label: mark('credit-label'),
    credits_id: first,
    credit_reason: mark('credit'),
    subtotal: -4250,
    total: -4250,
  })
  await put('invoice_lines', {
    invoice_id: first,
    position: 0,
    description: mark('line'),
    minutes: 60,
    rate: 4250,
    amount: 4250,
  })
  const payment = await put('invoice_payments', {
    invoice_id: first,
    provider: 'mock',
    test: false,
    reference: randomUUID(),
    session_id: hide('payment-session'),
    status: 'failed',
    amount: 4250,
    currency: 'EUR',
    sync_count: 0,
  })
  await put('payouts', {
    invoice_id: first,
    payment_id: payment,
    reference: randomUUID(),
    status: 'waiting',
    account_id: hide('payout-account'),
    transfer_id: hide('transfer'),
    amount: 4250,
    currency: 'EUR',
    reversed: 0,
  })
  await put('payout_accounts', {
    user_id: user,
    provider: 'mock',
    test: false,
    reference: randomUUID(),
    country: 'NL',
    account_id: hide('account'),
    status: 'ready',
  })

  /* --------------------------------------------- referrals, saved, alerts */

  const link = await put('referral_links', {
    code: mark('link-code'),
    job_id: job.id,
    user_id: user,
  })
  await put('referrals', {
    link_id: null,
    application_id: application,
    amount: 100,
    currency: 'EUR',
    stay_days: 90,
    status: 'applied',
  })
  await put('saved_jobs', { user_id: user, job_id: stage.secondJob })
  await put('job_alerts', {
    user_id: user,
    name: mark('alert'),
    query: mark('alert-query'),
    frequency: 'daily',
    unsubscribe_token: hide('unsubscribe'),
  })

  return { application, interview, card, link }
}

/** Whoever used the link of somebody, for the archive of whose link it is. */
export const referTo = (application: number, link: number) =>
  db.from('referrals').where('application_id', application).update({ link_id: link })
