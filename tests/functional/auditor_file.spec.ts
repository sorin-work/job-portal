import { inflateRawSync } from 'node:zlib'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { ApiClient } from '@japa/api-client'
import type Application from '#models/application'
import ApplicationNote from '#models/application_note'
import AuditLog from '#models/audit_log'
import type Company from '#models/company'
import CompanyLlmConnection from '#models/company_llm_connection'
import CompanyMember from '#models/company_member'
import GeneralInterviewGuide from '#models/general_interview_guide'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import InterviewMessage from '#models/interview_message'
import InterviewScorecard from '#models/interview_scorecard'
import type Job from '#models/job'
import LookAgainRequest from '#models/look_again_request'
import ScoreCheck from '#models/score_check'
import type User from '#models/user'
import { INTERVIEW_TERMS } from '#domain/interview'
import { LLM_PURPOSES, LLM_PURPOSE_KEYS, type LlmPurpose } from '#domain/llm'
import { deleteAccount } from '#services/account_deletion'
import { auditorFile } from '#services/auditor/file'
import { MODEL_USES, NO_USE } from '#services/auditor/sources'
import { attachTo } from '#services/general_interview_service'
import { askForPerson, invite, start, saveAnswer, takeTurn } from '#services/interview_service'
import { OWN_MODEL_NAME } from '#services/llm/company_connection'
import { fingerprintOf } from '#services/llm/instructions'
import { completeText } from '#services/llm/index'
import { moveApplication } from '#services/pipeline_service'
import { correctScore, scoreNow } from '#services/scorecard_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  drainJobs,
  fakeLlm,
} from '#tests/helpers'

const THIS_MONTH = DateTime.utc().toFormat('yyyy-MM')
const NOW = { from: THIS_MONTH, to: THIS_MONTH }

const guide = {
  introduction: null,
  topics: [
    { title: 'Topic one', lookFor: null },
    { title: 'Topic two', lookFor: null },
    { title: 'Topic three', lookFor: null },
  ],
  minutes: 30,
  maxQuestions: 9,
}
const ANSWER = 'I built the booking service with two colleagues.'
const verdict = (points: number) => ({
  quotes: ['built the booking service with two'],
  reason: 'It shows it. Something is missing.',
  score: points,
})

/* ---------------------------------------------------------------- reading */

/** Every file of an archive, by the list at its end. */
function unzip(zip: Buffer): Map<string, string> {
  const files = new Map<string, string>()
  const end = zip.length - 22
  let at = zip.readUInt32LE(end + 16)
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const size = zip.readUInt32LE(at + 20)
    const nameLength = zip.readUInt16LE(at + 28)
    const from = zip.readUInt32LE(at + 42) + 30 + nameLength
    const name = zip.subarray(at + 46, at + 46 + nameLength).toString()
    files.set(name, inflateRawSync(zip.subarray(from, from + size)).toString())
    at += 46 + nameLength
  }
  return files
}

function table(csv: string): Array<Record<string, string>> {
  const lines = csv
    .trimEnd()
    .split('\r\n')
    .map((line) =>
      [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(
        ([, quoted, plain]) => quoted?.replaceAll('""', '"') ?? plain
      )
    )
  const [header, ...rows] = lines
  return rows.map((row) => Object.fromEntries(header.map((name, index) => [name, row[index]])))
}

async function fileOf(company: Company, period = NOW) {
  const { zip } = await auditorFile(company.id, period)
  const files = unzip(zip)
  return {
    files,
    readme: files.get('README.txt')!.replace(/\s+/g, ' '),
    scores: table(files.get('interview-scores.csv')!),
    questions: table(files.get('interview-questions.csv')!),
    drafts: table(files.get('rejection-drafts.csv')!),
    models: table(files.get('models.csv')!),
  }
}

const scoresOf = async (company: Company, period = NOW) => {
  const { scores } = await fileOf(company, period)
  return scores
}

const readmeOf = async (company: Company) => {
  const { readme } = await fileOf(company)
  return readme
}

const propsOf = async <Props>(client: ApiClient, url: string, user?: User) => {
  const response = await asJson(client, url, user)
  return response.inertiaProps as Props
}

/* ---------------------------------------------------------------- setting */

/** A finished interview with answers to the first two topics, and no card yet. */
async function finished(
  options: { company?: Company; owner?: User; job?: Job; candidate?: User } = {}
) {
  const made = options.company ? null : await createCompany()
  const company = options.company ?? made!.company
  const owner = options.owner ?? made!.owner
  const job = options.job ?? (await createJob(company))
  const candidate = options.candidate ?? (await createUser({ fullName: 'Ana Pop' }))
  const application = await createApplication(job, candidate, 'reviewing')
  const at = DateTime.now().minus({ seconds: 20 })
  const interview = await Interview.create({
    applicationId: application.id,
    status: 'finished',
    endReason: 'time',
    guide,
    termsVersion: INTERVIEW_TERMS,
    expiresAt: at,
    startedAt: at,
    finishedAt: at,
    model: 'asked-last',
    connectionName: 'Environment',
  })
  await conversation(interview)
  return { company, owner, job, candidate, application, interview }
}

async function conversation(interview: Interview, model: string | null = 'question-model') {
  for (const [position, topic] of [0, 0, 1, 1].entries()) {
    const asks = position % 2 === 0
    await InterviewMessage.create({
      interviewId: interview.id,
      topic,
      followUp: position === 2,
      position,
      role: asks ? 'interviewer' : 'candidate',
      body: asks ? 'What did you build?' : ANSWER,
      ...(asks && model
        ? { model, connectionName: 'Environment', instructions: 'abcabcabcabc' }
        : {}),
    })
  }
}

/** Has it scored by the stand-in, as "Score now" does. */
async function score(application: Application, replaces: string | null, ...scores: number[]) {
  fakeLlm().answer('scoring', ...scores.map((one) => verdict(one)))
  await scoreNow(application, replaces)
  await drainJobs()
}

const cardOf = (interview: Interview) =>
  InterviewScorecard.findByOrFail('interviewId', interview.id)

const ownModel = (company: Company) =>
  CompanyLlmConnection.create({
    companyId: company.id,
    kind: 'openai_compatible',
    baseUrl: 'https://models.example.com/v1',
    model: 'own-model',
    apiKey: null,
    timeoutSeconds: 5,
    thinkingTokens: 0,
    inputPrice: null,
    outputPrice: null,
  })

const asJson = (client: ApiClient, url: string, user?: User) => {
  const request = client.get(url).withInertia()
  return user ? request.loginAs(user) : request
}

/* ------------------------------------------------------------------ tests */

test.group('The list of what models do', () => {
  test('every purpose has an entry or a reason why it needs none', ({ assert }) => {
    for (const purpose of LLM_PURPOSE_KEYS) {
      const entries = MODEL_USES.filter((use) => use.purpose === purpose)
      const reason = NO_USE[purpose]
      assert.isTrue(
        entries.length > 0 !== !!reason,
        `"${purpose}" (${LLM_PURPOSES[purpose]}) needs an entry in MODEL_USES or a reason in NO_USE, in app/services/auditor/sources.ts`
      )
    }
  })

  test('keys and names of files are there once', ({ assert }) => {
    const keys = MODEL_USES.map(({ key }) => key)
    assert.lengthOf(new Set(keys), keys.length)
    const names = MODEL_USES.flatMap(({ record }) => ('none' in record ? [] : [record.name]))
    assert.lengthOf(new Set(names), names.length)
    for (const name of names) assert.match(name, /^[a-z-]+\.csv$/)
  })
})

test.group('The file for an auditor', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('a score with its model, its instructions and no decision yet', async ({ assert }) => {
    const { company, owner, application } = await finished()
    await score(application, null, 4, 2)
    await correctScore(application, 1, owner, { score: 3, reason: 'I read it again.' })

    const { scores, files, readme, models } = await fileOf(company)
    // The third topic was never reached, so no model was asked about it.
    assert.lengthOf(scores, 2)
    const [first, second] = scores
    assert.containsSubset(first, {
      interview: 'for the advert',
      topic: '1',
      suggested: '4',
      model: 'fake-model',
      whose_model: 'the one of this site',
      person_changed_it_to: '',
      changed_by: '',
      score_that_counts: '4',
      next_step: 'none yet',
      next_step_on: '',
      next_step_by: '',
      stage_today: 'Reviewing',
      suggested_on: DateTime.utc().toISODate(),
    })
    assert.containsSubset(second, {
      suggested: '2',
      person_changed_it_to: '3',
      changed_by: 'a person of the team (owner)',
      correction_was_about: 'this suggestion',
      score_that_counts: '3',
    })
    assert.equal(first.applicant, second.applicant)

    // The very text that was sent is in the file, under its fingerprint.
    const card = await db.from('interview_scorecards').first()
    assert.equal(first.instructions, card.instructions)
    const told = files.get(`instructions/scoring-${first.instructions}.txt`)!
    assert.include(told, 'suggest a score for that topic')
    assert.equal(fingerprintOf(told.slice(0, -1)), first.instructions)

    assert.include(readme, '2 rows. In 1 of them a person put something else in its place.')
    assert.deepEqual(
      models.map((row) => [row.used_for, row.model, row.answers, row.instructions]),
      [['Scoring interviews', 'fake-model', '2', first.instructions]]
    )
  })

  test('a model that was replaced: both suggestions stay, each with its correction', async ({
    assert,
  }) => {
    const { company, owner, application, interview } = await finished()
    await score(application, null, 4, 2)
    await correctScore(application, 0, owner, { score: 1, reason: null })
    await ownModel(company)
    const before = await cardOf(interview)
    // The app was not told which model it was before.
    await before.merge({ model: 'old-model' }).save()
    await score(application, before.scoredAt!.toISO(), 5, 3)

    const { scores } = await fileOf(company)
    const short = scores.map((row) => [
      row.model,
      row.whose_model,
      row.topic,
      row.suggested,
      row.person_changed_it_to,
      row.correction_was_about,
      row.score_that_counts,
    ])
    assert.deepEqual(short, [
      ['old-model', 'the one of this site', '1', '4', '1', 'this suggestion', ''],
      ['old-model', 'the one of this site', '2', '2', '', '', ''],
      ['own-model', "the company's own", '1', '5', '1', 'an earlier suggestion', '1'],
      ['own-model', "the company's own", '2', '3', '', '', '3'],
    ])
    assert.equal(scores[0].scored_again_on, DateTime.utc().toISODate())
    // What was replaced keeps no word about the candidate.
    const { earlier } = await cardOf(interview)
    assert.notInclude(JSON.stringify(earlier), 'booking')
  })

  test('says "not recorded" for what older rows do not know', async ({ assert }) => {
    const { company, application, interview, owner } = await finished()
    await db.from('interview_messages').update({
      model: null,
      connection_name: null,
      instructions: null,
    })
    await InterviewScorecard.create({
      interviewId: interview.id,
      topics: [
        { title: 'Topic one', score: 4, gap: null, reason: 'So.', quotes: ['built'] },
        { title: 'Topic two', score: null, gap: 'no_evidence', reason: null, quotes: [] },
        { title: 'Topic three', score: null, gap: 'not_reached', reason: null, quotes: [] },
      ],
      interviewFinishedAt: interview.finishedAt,
      scoredAt: DateTime.now(),
      model: 'fake-model',
      tries: 0,
    })
    await AuditLog.create({
      actorId: owner.id,
      actorEmail: owner.email,
      actorRole: 'employer',
      companyId: company.id,
      action: 'application.rejection_ai',
      subjectType: 'application',
      subjectId: application.id,
      meta: { answered: true, notes: 2 },
      ip: null,
    })
    const { scores, questions, drafts } = await fileOf(company)
    assert.deepEqual(
      scores.map((row) => [row.instructions, row.whose_model, row.suggested]),
      [
        ['not recorded', 'not recorded', '4'],
        ['not recorded', 'not recorded', 'not enough to say'],
      ]
    )
    assert.deepEqual(
      questions.map((row) => [row.model, row.instructions, row.model_recorded]),
      Array.from({ length: 2 }, () => [
        'asked-last',
        'not recorded',
        'for the last question of the interview',
      ])
    )
    assert.containsSubset(drafts[0], {
      model: 'not recorded',
      whose_model: 'not recorded',
      instructions: 'not recorded',
      answer: 'not recorded',
      notes_given: '2',
      text_sent: 'nothing yet',
    })
  })

  test('questions are kept with the model that wrote each of them', async ({ assert }) => {
    mail.fake()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    await InterviewGuide.create({ jobId: job.id, enabled: true, inviteEveryone: false, ...guide })
    const application = await createApplication(job, undefined, 'reviewing')
    fakeLlm().answer(
      'interview',
      'What did you build?',
      { vague: true, followUp: 'Which part was yours?' },
      { vague: false, next: 'How do you decide?' }
    )
    await invite(application, owner)
    const find = () => Interview.findByOrFail('applicationId', application.id)
    const interview = async () => {
      const row = await find()
      await row.load('messages')
      await row.load('application', (q) => q.preload('job', (one) => one.preload('company')))
      return row
    }
    await start(await interview(), INTERVIEW_TERMS)
    await takeTurn(await interview())
    await saveAnswer(await interview(), 0, 'Things.')
    await ownModel(company)
    await takeTurn(await interview())
    await saveAnswer(await interview(), 2, ANSWER)

    // Nobody reads along, so neither does this file.
    const during = await fileOf(company)
    assert.lengthOf(during.questions, 0)
    await db.from('interviews').update({ status: 'finished', finished_at: new Date() })
    const { questions } = await fileOf(company)
    assert.deepEqual(
      questions.map((row) => [row.topic, row.question, row.model, row.whose_model]),
      [
        ['1', 'opens the topic', 'fake-model', 'the one of this site'],
        ['1', 'follows up on an answer', 'own-model', "the company's own"],
      ]
    )
    assert.match(questions[0].instructions, /^[0-9a-f]{12}$/)
  })

  test('a rejection: whether the draft was sent, changed or not used', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const cases = [
      { message: 'The job needs more SQL than we saw.', confirmed: true },
      { message: 'The job needs more SQL. Thank you for the talk.' },
      {},
    ]
    for (const said of cases) {
      const application = await createApplication(job, undefined, 'reviewing')
      const note = await ApplicationNote.create({
        applicationId: application.id,
        authorId: owner.id,
        body: 'Little SQL so far, could not explain a join.',
      })
      fakeLlm().answer('rejection', { text: cases[0].message })
      const draft = await client
        .post(`/employer/applications/${application.id}/rejection-draft`)
        .json({ notes: [note.id] })
        .withCsrfToken()
        .loginAs(owner)
      draft.assertStatus(200)
      assert.notProperty(draft.body(), 'by')
      const moved = await client
        .post(`/employer/applications/${application.id}/status`)
        .json({ status: 'rejected', ...said })
        .withCsrfToken()
        .withSession(draft.session())
        .loginAs(owner)
        .redirects(0)
      moved.assertStatus(302)
    }
    const { drafts } = await fileOf(company)
    assert.sameMembers(
      drafts.map((row) => row.text_sent),
      ['the draft, word for word', 'another text', 'no text']
    )
    for (const row of drafts) {
      assert.containsSubset(row, {
        model: 'fake-model',
        answer: 'a draft',
        notes_given: '1',
        asked_by: 'a person of the team (owner)',
        next_step: 'Rejected',
        next_step_by: 'a person of the team (owner)',
      })
    }
  })

  test('nothing anybody wrote, no name, no time and no id gets in', async ({ assert }) => {
    mail.fake()
    const MARK = 'zq7mark'
    const { company, owner } = await createCompany()
    const [job, candidate] = [await createJob(company), await createUser()]
    // Numbers nobody would take for a count, before anything refers to them.
    await db.from('jobs').where('id', job.id).update({ id: 66_000_001 })
    await db.from('users').where('id', candidate.id).update({ id: 77_000_001 })
    job.$attributes.id = 66_000_001
    candidate.$attributes.id = 77_000_001
    await db.rawQuery(
      `select setval('applications_id_seq', greatest(88000001, nextval('applications_id_seq')))`
    )

    const { application, interview } = await finished({ company, owner, job, candidate })
    await score(application, null, 4, 2)
    await correctScore(application, 0, owner, { score: 3, reason: 'Because.' })
    const { scoredAt } = await cardOf(interview)
    await score(application, scoredAt!.toISO(), 5, 2)
    await GeneralInterviewGuide.create({ field: 'backend', version: 1, enabled: true, ...guide })
    const general = await generalOf(candidate)
    await attachTo(application.id, ['backend'], db.connection() as never)
    await LookAgainRequest.create({
      interviewId: interview.id,
      reason: 'Please.',
      askedAt: DateTime.now(),
      dueAt: DateTime.now(),
      aboutScoredAt: DateTime.now(),
      scoresBefore: [4, 2],
      judgedBy: [owner.id],
      answer: 'We did.',
      changed: false,
      answeredAt: DateTime.now(),
      answeredById: owner.id,
      answeredByJudge: true,
    })
    await AuditLog.create({
      actorId: owner.id,
      actorEmail: owner.email,
      actorRole: 'employer',
      companyId: company.id,
      action: 'application.rejection_ai',
      subjectType: 'application',
      subjectId: application.id,
      meta: { answered: true, notes: 1, model: 'fake-model', own: false, draft: true },
      ip: '10.0.0.1',
    })
    await moveApplication(application, 'rejected', owner, company, {
      reason: null,
      message: 'No.',
      isDraft: false,
    })
    await ScoreCheck.create({
      setVersion: 1,
      promptHash: 'x',
      connectionName: 'Environment',
      model: 'fake-model',
      redacted: true,
      transcripts: 1,
      questions: 0,
      problem: null,
      finishedAt: DateTime.now(),
    })

    // Every column with text in every table the file reads. Left out are keys
    // that the program chose, and what the file is about: the model and what
    // the app itself told it.
    const keys: Record<string, string[]> = {
      users: ['role'],
      companies: [],
      company_members: ['role'],
      jobs: ['status', 'remote_policy', 'employment_type', 'seniority', 'salary_period'],
      applications: ['status'],
      application_status_changes: ['from_status', 'to_status'],
      application_rejections: ['reason'],
      application_general_interviews: ['field'],
      interviews: ['status', 'end_reason', 'field', 'model', 'person_answer'],
      interview_messages: ['role', 'model', 'instructions'],
      interview_scorecards: ['model', 'instructions'],
      interview_score_corrections: [],
      look_again_requests: [],
      audit_logs: ['action', 'subject_type'],
      llm_calls: ['purpose', 'model', 'instructions', 'outcome'],
      llm_instructions: ['purpose', 'fingerprint', 'text'],
      score_checks: ['model', 'instructions'],
      score_check_results: ['variant', 'gap'],
      forgotten_suggestions: ['source'],
    }
    let marked = 0
    for (const [name, left] of Object.entries(keys)) {
      const columns = await db
        .from('information_schema.columns')
        .where('table_schema', 'public')
        .where('table_name', name)
        .whereIn('data_type', ['text', 'character varying', 'character'])
        .where('is_generated', 'NEVER')
        .select('column_name', 'character_maximum_length as max')
      assert.includeMembers(
        columns.map((row) => row.column_name),
        left
      )
      for (const { column_name: column, max } of columns) {
        if (left.includes(column)) continue
        const text = `left(? || ' ${column} ' || ctid::text, ${max ?? 1000})`
        await db.rawQuery(`update "${name}" set "${column}" = ${text}`, [MARK])
        marked += 1
      }
    }
    assert.isAbove(marked, 40)
    await db.rawQuery(
      `update interview_scorecards set topics = (
         select jsonb_agg(topic || jsonb_build_object('title', ?::text, 'reason', ?::text, 'quotes', jsonb_build_array(?::text)))
           from jsonb_array_elements(topics) as topic)`,
      [MARK, MARK, MARK]
    )
    await db.rawQuery(`update interviews set guide = jsonb_build_object('introduction', ?::text)`, [
      MARK,
    ])

    const { files, scores, questions, drafts } = await fileOf(company)
    assert.lengthOf(scores, 6)
    assert.lengthOf(questions, 4)
    assert.lengthOf(drafts, 1)
    assert.sameMembers(
      [...new Set(scores.map((row) => row.interview))],
      ['for the advert', 'general interview']
    )
    for (const [name, text] of files) {
      assert.notInclude(text.toLowerCase(), MARK, name)
      for (const id of [application.id, job.id, candidate.id]) {
        assert.notInclude(text, String(id), name)
      }
      if (name.endsWith('.csv')) assert.notMatch(text, /\d\d:\d\d/, name)
    }
    assert.isAbove(application.id, 88_000_000)
    assert.isNumber(general.id)
  })

  /** A general interview that counts, with a card. */
  async function generalOf(candidate: User) {
    const at = DateTime.now().minus({ seconds: 30 })
    const interview = await Interview.create({
      candidateId: candidate.id,
      field: 'backend',
      guideVersion: 1,
      status: 'finished',
      endReason: 'complete',
      guide,
      termsVersion: INTERVIEW_TERMS,
      expiresAt: at,
      startedAt: at,
      finishedAt: at,
    })
    await conversation(interview, 'general-model')
    await InterviewScorecard.create({
      interviewId: interview.id,
      topics: guide.topics.map(({ title }, index) =>
        index < 2
          ? { title, score: 4 as const, gap: null, reason: 'So.', quotes: ['built'] }
          : { title, score: null, gap: 'not_reached' as const, reason: null, quotes: [] }
      ),
      interviewFinishedAt: at,
      scoredAt: at,
      model: 'general-model',
      connectionName: 'Environment',
      tries: 0,
    })
    return interview
  }

  test('a general interview as far as the company may know', async ({ assert }) => {
    const candidate = await createUser()
    const general = await generalOf(candidate)
    const { company, owner } = await createCompany()
    const other = await createCompany()
    const application = await createApplication(await createJob(company), candidate, 'reviewing')
    const elsewhere = await createApplication(
      await createJob(other.company),
      candidate,
      'reviewing'
    )
    assert.lengthOf(await scoresOf(company), 0)

    await attachTo(application.id, ['backend'], db.connection() as never)
    await attachTo(elsewhere.id, ['backend'], db.connection() as never)
    const of = (one: Company) => ({ interviewId: general.id, companyId: one.id })
    await correctScore(of(other.company), 0, other.owner, { score: 1, reason: null })
    await correctScore(of(company), 1, owner, { score: 5, reason: null })
    const { scores } = await fileOf(company)
    // The correction of the other company is not in it.
    assert.deepEqual(
      scores.map((row) => [row.interview, row.suggested, row.score_that_counts]),
      [
        ['general interview', '4', '4'],
        ['general interview', '4', '5'],
      ]
    )

    // Taken off: as if it had never been there, and not counted either.
    await db.from('application_general_interviews').where('application_id', application.id).delete()
    const after = await fileOf(company)
    assert.lengthOf(after.scores, 0)
    assert.include(after.readme, 'No suggestion of this period is known to have been deleted.')
  })

  test('who asked for a person: nobody sees what was suggested, also not here', async ({
    assert,
  }) => {
    mail.fake()
    const { company, owner, application, interview } = await finished()
    await score(application, null, 4, 2)
    await correctScore(application, 0, owner, { score: 1, reason: null })
    await db
      .from('interviews')
      .where('id', interview.id)
      .update({ status: 'active', expires_at: DateTime.now().plus({ hours: 1 }).toJSDate() })
    assert.lengthOf(await scoresOf(company), 0)
    const row = await Interview.query()
      .where('id', interview.id)
      .preload('messages')
      .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
      .firstOrFail()
    assert.isTrue(await askForPerson(row))

    const { scores } = await fileOf(company)
    for (const one of scores) {
      assert.containsSubset(one, {
        suggested: 'not shown',
        why_no_score: 'the applicant asked for a person',
        person_changed_it_to: '',
        score_that_counts: '',
      })
    }
    assert.lengthOf(scores, 2)
  })

  test('deleted accounts are counted, and nothing else is left of them', async ({ assert }) => {
    mail.fake()
    const { company, owner, job, application, candidate } = await finished()
    await score(application, null, 4, 2)
    const stays = await finished({ company, owner, job })
    await score(stays.application, null, 3, 3)
    const second = await finished({ company, owner, job })
    await score(second.application, null, 1, 1)

    await deleteAccount(candidate)
    await deleteAccount(second.candidate)
    const { scores, readme, files } = await fileOf(company)
    assert.deepEqual(
      scores.map((row) => [row.applicant, row.suggested]),
      [
        ['1', '3'],
        ['1', '3'],
      ]
    )
    assert.include(
      readme,
      '4 questions, 4 suggested scores of this period belong to deleted accounts.'
    )
    assert.notInclude(files.get('interview-scores.csv')!, 'Deleted candidate')

    // Another month knows nothing of it, and neither does another company.
    const before = DateTime.utc().minus({ months: 1 }).toFormat('yyyy-MM')
    const earlier = await fileOf(company, { from: before, to: before })
    assert.lengthOf(earlier.scores, 0)
    assert.notInclude(earlier.readme, 'belong to deleted accounts')
    const other = await createCompany()
    assert.notInclude(await readmeOf(other.company), 'belong to deleted accounts')
    assert.sameMembers(Object.keys((await db.from('forgotten_suggestions').first())!), [
      'id',
      'company_id',
      'source',
      'month',
      'count',
    ])
  })

  test('says how many accounts were deleted before there was a count', async ({ assert }) => {
    const { company } = await createCompany()
    await db.table('forgotten_suggestions').insert({
      company_id: company.id,
      source: 'uncounted',
      month: `${THIS_MONTH}-01`,
      count: 7,
    })
    assert.include(await readmeOf(company), '7 applications that were sent in this period')
  })

  test('the same person has one number in a file, whatever the advert', async ({ assert }) => {
    const { company, owner, application, candidate } = await finished()
    await score(application, null, 4, 2)
    const again = await finished({
      company,
      owner,
      job: await createJob(company),
      candidate,
    })
    await score(again.application, null, 3, 3)
    await moveApplication(again.application, 'interview', owner, company)
    await db.table('application_status_changes').insert({
      application_id: again.application.id,
      from_status: 'interview',
      to_status: 'withdrawn',
      changed_by_id: candidate.id,
      created_at: new Date(),
    })

    const { scores } = await fileOf(company)
    assert.lengthOf(scores, 4)
    assert.lengthOf(new Set(scores.map((row) => row.applicant)), 1)
    assert.lengthOf(new Set(scores.map((row) => row.advert)), 2)
    assert.sameMembers([...new Set(scores.map((row) => row.next_step))], ['none yet', 'Interview'])
  })

  test('the last month counts to its last moment, in UTC', async ({ assert }) => {
    const { company, application, interview } = await finished()
    await score(application, null, 4, 2)
    await db.from('applications').update({ created_at: '2026-01-01T00:00:00Z' })
    const put = (at: string) =>
      db.from('interview_scorecards').where('interview_id', interview.id).update({ scored_at: at })
    const found = async (month: string) => {
      const rows = await scoresOf(company, { from: month, to: month })
      return rows.length
    }
    await put('2026-05-31T23:59:59.900Z')
    assert.equal(await found('2026-05'), 2)
    assert.equal(await found('2026-06'), 0)
    await put('2026-06-01T00:00:00Z')
    assert.equal(await found('2026-05'), 0)
    assert.equal(await found('2026-06'), 2)
  })

  test('changed instructions are another version, and the old text stays', async ({ assert }) => {
    fakeLlm().answer('drafting', 'One.', 'Two.', 'Three.')
    const { company } = await createCompany()
    const ask = (system: string) =>
      completeText({ purpose: 'drafting', system, messages: [] }, { companyId: company.id })
    const first = await ask('Write.')
    const same = await ask('Write.')
    const other = await ask('Write well.')
    assert.equal(first.instructions, same.instructions)
    assert.notEqual(first.instructions, other.instructions)
    const { files, models } = await fileOf(company)
    assert.equal(files.get(`instructions/drafting-${first.instructions}.txt`), 'Write.\n')
    assert.equal(files.get(`instructions/drafting-${other.instructions}.txt`), 'Write well.\n')
    assert.sameMembers(
      models.map((row) => row.answers),
      ['2', '1']
    )
  })
})

test.group('Who gets the file', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const url = `/employer/ai/file?from=${THIS_MONTH}&to=${THIS_MONTH}`

  test('owners, and it is in the activity log', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const response = await client.get(url).loginAs(owner)
    response.assertStatus(200)
    assert.equal(response.header('content-type'), 'application/zip')
    assert.include(response.header('content-disposition')!, `ai-record-${THIS_MONTH}-to-`)
    assert.include(response.header('cache-control')!, 'no-store')
    const log = await AuditLog.query().where('company_id', company.id)
    assert.deepEqual(
      log.map(({ action, meta }) => [action, meta]),
      [['company.ai_record', { from: THIS_MONTH, to: THIS_MONTH, rows: 0 }]]
    )
  })

  test('nobody else in the team, and no candidate', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    for (const role of ['recruiter', 'hiring_manager', 'interviewer'] as const) {
      const member = await addMember(company, role)
      const refused = await client.get(url).loginAs(member)
      refused.assertStatus(403)
      const page = await asJson(client, '/employer/ai', member)
      if (role === 'interviewer') page.assertStatus(403)
      else assert.isNull((page.inertiaProps as { months: string[] | null }).months)
    }
    const candidate = await client.get(url).loginAs(await createUser())
    assert.notEqual(candidate.status(), 200)
    // The right counts at the moment of the download.
    await addMember(company, 'owner')
    await CompanyMember.query().where('user_id', owner.id).update({ role: 'recruiter' })
    const former = await client.get(url).loginAs(owner)
    former.assertStatus(403)
    assert.lengthOf(await AuditLog.query().where('company_id', company.id), 0)
  })

  test('an admin has that of the house company and of no other', async ({ client, assert }) => {
    const { company } = await finished()
    await db.from('companies').update({ is_house: false })
    const { company: house } = await createCompany()
    await house.merge({ isHouse: true }).save()
    const admin = await createUser({ role: 'admin' })
    const response = await client.get(url).loginAs(admin)
    response.assertStatus(200)
    const [entry] = await AuditLog.query().where('action', 'company.ai_record')
    assert.equal(entry.companyId, house.id)
    assert.notEqual(entry.companyId, company.id)
  })

  test('a period that makes no sense is refused and not guessed', async ({ client, assert }) => {
    const { owner } = await createCompany()
    for (const period of ['from=2026-12&to=2026-01', 'from=2020-01&to=2026-01', 'from=x', '']) {
      const response = await client.get(`/employer/ai/file?${period}`).loginAs(owner).redirects(0)
      assert.equal(response.status(), 302, period)
    }
    assert.lengthOf(await AuditLog.all(), 0)
  })
})

test.group('What AI does, in plain words', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  type Page = { uses: Array<{ key: string; facts: Array<[string, string]> }> }
  const keysOf = (response: { inertiaProps: unknown }) =>
    (response.inertiaProps as Page).uses.map(({ key }) => key)

  test('switching a purpose off removes its paragraph everywhere', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const purposes: LlmPurpose[] = [
      'interview',
      'scoring',
      'rejection',
      'transcription',
      'speech',
      'drafting',
    ]
    for (const off of [null, ...purposes]) {
      fakeLlm({ available: purposes.filter((purpose) => purpose !== off) })
      const expected = MODEL_USES.filter(
        ({ purpose }) =>
          purpose === null || (purpose !== off && purposes.includes(purpose as LlmPurpose))
      ).map(({ key }) => key)
      const own = await asJson(client, '/employer/ai', owner)
      const all = await asJson(client, `/companies/${company.slug}/ai`)
      assert.deepEqual(keysOf(own), expected, `without ${off}`)
      assert.deepEqual(keysOf(all), expected, `without ${off}`)
      const { files } = await fileOf(company)
      const text = files.get('what-the-models-do.txt')!
      for (const use of MODEL_USES) {
        assert.equal(text.includes(use.title), expected.includes(use.key), use.key)
      }
    }
  })

  test('without a model there is only the calculation', async ({ client, assert }) => {
    fakeLlm({ available: false })
    const { company } = await createCompany()
    const page = await asJson(client, `/companies/${company.slug}/ai`)
    assert.deepEqual(keysOf(page), ['matching'])
    const { files } = await fileOf(company)
    assert.include(files.get('what-the-models-do.txt')!, 'No AI model is set up')
  })

  test('the company reads which model it is, everybody else only whose', async ({
    client,
    assert,
  }) => {
    fakeLlm()
    const { company, owner } = await createCompany()
    await ownModel(company)
    const own = JSON.stringify(await propsOf(client, '/employer/ai', owner))
    assert.include(own, 'own-model')
    assert.include(own, 'fake-model')
    const page = await asJson(client, `/companies/${company.slug}/ai`)
    page.assertStatus(200)
    const all = JSON.stringify(page.inertiaProps)
    assert.include(all, 'One the company has chosen itself')
    for (const inside of ['own-model', 'fake-model', 'models.example.com', OWN_MODEL_NAME]) {
      assert.notInclude(all, inside)
    }
  })

  test('a suspended company has no public page, like its other one', async ({ client }) => {
    const { company } = await createCompany()
    await company.merge({ suspendedAt: DateTime.now() }).save()
    const page = await asJson(client, `/companies/${company.slug}/ai`)
    page.assertStatus(404)
    const none = await asJson(client, '/companies/no-such-company/ai')
    none.assertStatus(404)
  })

  test('the page before an interview leads there', async ({ client, assert }) => {
    mail.fake()
    fakeLlm()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    await InterviewGuide.create({ jobId: job.id, enabled: true, inviteEveryone: false, ...guide })
    const candidate = await createUser()
    const application = await createApplication(job, candidate, 'reviewing')
    await invite(application, owner)
    const interview = await Interview.findByOrFail('applicationId', application.id)
    const { interview: shown } = await propsOf<{ interview: { job: { ai: string } } }>(
      client,
      `/interviews/${interview.id}`,
      candidate
    )
    const { ai } = shown.job
    assert.equal(ai, `/companies/${company.slug}/ai`)
    const there = await asJson(client, ai, candidate)
    there.assertStatus(200)
  })
})
