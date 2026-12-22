import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import Application from '#models/application'
import ApplicationStatusChange from '#models/application_status_change'
import AuditLog from '#models/audit_log'
import GeneralInterviewGuide from '#models/general_interview_guide'
import Interview from '#models/interview'
import InterviewMessage from '#models/interview_message'
import InterviewScoreCorrection from '#models/interview_score_correction'
import InterviewScorecard from '#models/interview_scorecard'
import TalentProfile from '#models/talent_profile'
import type User from '#models/user'
import { deleteAccount } from '#services/account_deletion'
import { attachTo } from '#services/general_interview_service'
import { closeOverdueInterviews } from '#services/interview_service'
import { LlmFailed } from '#services/llm/index'
import { addSkill } from '#services/profile_service'
import { scoreFinishedInterviews } from '#services/scorecard_service'
import { saveTalentSettings, switchOn } from '#services/talent_service'
import { INTERVIEW_TERMS, TERMS_WITH_GENERAL } from '#domain/interview'
import type { GeneralField } from '#domain/general_interview'
import { createApplication, createCompany, createJob, createUser, fakeLlm } from '#tests/helpers'

const content = {
  introduction: null,
  topics: [
    { title: 'Topic one', lookFor: 'SECRET one' },
    { title: 'Topic two', lookFor: 'SECRET two' },
    { title: 'Topic three', lookFor: null },
  ],
  minutes: 30,
  maxQuestions: 9,
}
const LONG = 'I built the booking service with two colleagues and ran it for three years.'

const saveGuide = (overrides: Partial<GeneralInterviewGuide> = {}) =>
  GeneralInterviewGuide.create({
    field: 'backend',
    version: 1,
    enabled: true,
    ...content,
    ...overrides,
  })

/** A finished interview with one answer, and the note of when it started. */
async function taken(
  user: User,
  options: { finishedAt?: DateTime; answer?: string; field?: GeneralField } = {}
) {
  const { finishedAt = DateTime.now().minus({ months: 2 }), answer = LONG } = options
  const field = options.field ?? 'backend'
  const interview = await Interview.create({
    candidateId: user.id,
    field,
    guideVersion: 1,
    status: 'finished',
    endReason: 'complete',
    guide: content,
    termsVersion: INTERVIEW_TERMS,
    expiresAt: finishedAt,
    consentedAt: finishedAt,
    startedAt: finishedAt.minus({ minutes: 20 }),
    finishedAt,
  })
  const turn = { interviewId: interview.id, topic: 0, followUp: false }
  await InterviewMessage.create({
    ...turn,
    position: 0,
    role: 'interviewer',
    body: 'What did you build?',
  })
  await InterviewMessage.create({ ...turn, position: 1, role: 'candidate', body: answer })
  await db.rawQuery(
    `INSERT INTO general_interview_attempts (user_id, field, last_started_at) VALUES (?, ?, ?)
     ON CONFLICT (user_id, field) DO UPDATE SET last_started_at = excluded.last_started_at`,
    [user.id, field, interview.startedAt!.toJSDate()]
  )
  return interview
}

async function card(interview: Interview) {
  return InterviewScorecard.create({
    interviewId: interview.id,
    topics: content.topics.map(({ title }) => ({
      title,
      score: 4 as const,
      gap: null,
      reason: 'Because.',
      quotes: ['with two colleagues'],
    })),
    interviewFinishedAt: interview.finishedAt,
    scoredAt: interview.finishedAt!.plus({ minutes: 5 }),
    model: 'fake-model',
    tries: 0,
  })
}

/** An advert of a new company with this candidate's application. */
async function applied(
  candidate: User,
  { attached = true, status = 'reviewing' as Application['status'] } = {}
) {
  const { company, owner } = await createCompany()
  const job = await createJob(company)
  const application = await createApplication(job, candidate, status)
  if (attached) await db.transaction((trx) => attachTo(application.id, ['backend'], trx))
  return { company, owner, job, application }
}

type Shown = {
  id: number
  finishedAt: string
  valid: boolean
  topics: Array<{ lookFor: string | null; exchanges: Array<{ answer: string | null }> }>
  scorecard: {
    status: string
    canScore: boolean
    card: { topics: Array<{ correction: { score: number | null } | null }> } | null
  } | null
}

async function teamSees(client: ApiClient, owner: User, application: Application) {
  const response = await client
    .get(`/employer/applications/${application.id}`)
    .withInertia()
    .loginAs(owner)
  const props = response.inertiaProps as { generalInterviews: Shown[] }
  return { text: JSON.stringify(props), interviews: props.generalInterviews }
}

function send(
  client: ApiClient,
  user: User,
  method: 'post' | 'put' | 'delete',
  url: string,
  body = {}
) {
  return client[method](url).json(body).withCsrfToken().loginAs(user).redirects(0)
}

const open = (client: ApiClient, user: User, field = 'backend') =>
  send(client, user, 'post', `/profile/interviews/${field}`)

const mine = (user: User) => Interview.query().where('candidate_id', user.id).orderBy('id')

test.group('General interviews: taking one', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('from the profile to the application of a company', async ({ client, assert }) => {
    const { mails } = mail.fake()
    await saveGuide({ version: 1 })
    await saveGuide({ version: 2 })
    const user = await createUser({ fullName: 'Ana Pop' })
    const good = (next: string | null) => ({ vague: false, followUp: '', ...(next && { next }) })
    const llm = fakeLlm().answer('interview', 'First?', good('Second?'), good('Third?'), good(null))

    const opened = await open(client, user)
    const [interview] = await mine(user)
    const url = `/interviews/${interview.id}`
    opened.assertHeader('location', url)

    // Nothing is asked and no month is used up by looking at it.
    const page = await client.get(url).withInertia().loginAs(user)
    const before = page.inertiaProps.interview as Record<string, unknown>
    assert.deepInclude(before, { status: 'invited', applicationId: null, block: null })
    assert.deepInclude(before.general as object, { field: 'backend', replaces: false })
    assert.notInclude(JSON.stringify(before), 'SECRET')
    assert.lengthOf(await db.from('general_interview_attempts'), 0)

    // The explanation has to be the one about readers they pick.
    for (const terms of [undefined, TERMS_WITH_GENERAL - 1]) {
      await send(client, user, 'post', `${url}/start`, { consent: true, terms })
      await interview.refresh()
      assert.equal(interview.status, 'invited')
    }

    await send(client, user, 'post', `${url}/start`, { consent: true, terms: INTERVIEW_TERMS })
    for (const question of [0, 2, 4]) {
      const next = await client.post(`${url}/next`).withCsrfToken().loginAs(user)
      next.assertStatus(200)
      await send(client, user, 'post', `${url}/answers`, { question, body: LONG })
    }
    await client.post(`${url}/next`).withCsrfToken().loginAs(user)
    await interview.refresh()
    assert.equal(interview.endReason, 'complete')
    assert.equal(interview.guideVersion, 2)
    assert.equal(interview.termsVersion, INTERVIEW_TERMS)
    for (const { prompt } of llm.calls) {
      assert.include(prompt, 'Backend development')
      for (const secret of ['SECRET', 'Ana', user.email]) assert.notInclude(prompt, secret)
    }

    const topic = { quotes: ['built the booking service'], reason: 'So.', score: 4 }
    llm.answer('scoring', topic, topic, topic)
    assert.equal(await scoreFinishedInterviews(), 1)

    // The team that has the application knows nothing before it is attached.
    const { application, owner } = await applied(user, { attached: false })
    const without = await teamSees(client, owner, application)
    assert.deepEqual(without.interviews, [])
    const attachment = `/applications/${application.id}/general-interviews/backend`
    await send(client, user, 'post', attachment)
    const { interviews } = await teamSees(client, owner, application)
    assert.lengthOf(interviews, 1)
    assert.equal(interviews[0].topics[0].exchanges[0].answer, LONG)
    assert.deepInclude(interviews[0].scorecard!, { status: 'ready', canScore: false })
    mails.assertNoneQueued()

    await send(client, user, 'delete', attachment)
    const after = await teamSees(client, owner, application)
    assert.deepEqual(after.interviews, [])
  })

  test('once a month, and deleting it is no way around', async ({ client, assert }) => {
    fakeLlm()
    await saveGuide()
    const user = await createUser()
    await taken(user, { finishedAt: DateTime.now().minus({ days: 10 }) })
    const refused = await open(client, user)
    assert.include(refused.flashMessage('error'), 'once a month')

    await send(client, user, 'delete', '/profile/interviews/backend')
    assert.lengthOf(await mine(user), 0)
    const again = await open(client, user)
    assert.include(again.flashMessage('error'), 'once a month')

    // Another field is another interview.
    await saveGuide({ field: 'data' })
    await open(client, user, 'data')
    assert.lengthOf(await mine(user), 1)
  })

  test('stopping deletes the attempt, and costs the month only after a question', async ({
    client,
    assert,
  }) => {
    fakeLlm().answer('interview', 'First?')
    await saveGuide()
    const user = await createUser()
    const start = async () => {
      await open(client, user)
      const [interview] = await mine(user)
      const url = `/interviews/${interview.id}`
      await send(client, user, 'post', `${url}/start`, { consent: true, terms: INTERVIEW_TERMS })
      return url
    }
    await start()
    await send(client, user, 'post', '/profile/interviews/backend/stop')
    assert.lengthOf(await mine(user), 0)

    const url = await start()
    await client.post(`${url}/next`).withCsrfToken().loginAs(user)
    await send(client, user, 'post', '/profile/interviews/backend/stop')
    assert.lengthOf(await mine(user), 0)
    const refused = await open(client, user)
    assert.include(refused.flashMessage('error'), 'once a month')
  })

  test('an attempt that breaks off for a technical reason can be repeated at once', async ({
    client,
    assert,
  }) => {
    fakeLlm().answer('interview', new LlmFailed('timeout'))
    await saveGuide()
    const user = await createUser()
    await open(client, user)
    const [interview] = await mine(user)
    const url = `/interviews/${interview.id}`
    await send(client, user, 'post', `${url}/start`, { consent: true, terms: INTERVIEW_TERMS })
    await client.post(`${url}/next`).withCsrfToken().loginAs(user)
    await interview.refresh()
    await interview.merge({ turnsTried: 1000 }).save()
    await client.post(`${url}/next`).withCsrfToken().loginAs(user)
    await interview.refresh()
    assert.equal(interview.endReason, 'technical')

    await open(client, user)
    const [fresh, ...others] = await mine(user)
    assert.lengthOf(others, 0)
    assert.notEqual(fresh.id, interview.id)
  })

  test('not without a model, a guide that is on, a confirmed address or as somebody else', async ({
    client,
    assert,
  }) => {
    fakeLlm()
    const user = await createUser()
    await open(client, user)
    await saveGuide({ enabled: false })
    const off = await open(client, user)
    assert.include(off.flashMessage('error'), 'not offered')
    await saveGuide({ version: 2 })
    fakeLlm({ available: false })
    await open(client, user)
    assert.lengthOf(await mine(user), 0)

    fakeLlm()
    const unconfirmed = await createUser({ verified: false })
    const sent = await open(client, unconfirmed)
    sent.assertHeader('location', '/verify-email')
    const { owner } = await createCompany()
    await open(client, owner)
    assert.lengthOf(await Interview.query().whereNotNull('candidate_id'), 0)

    const interview = await taken(user)
    const foreign = await client.get(`/interviews/${interview.id}`).loginAs(await createUser())
    foreign.assertStatus(404)
    const person = await send(client, user, 'post', `/interviews/${interview.id}/person`)
    assert.include(person.flashMessage('error'), 'No company')
  })
})

test.group('General interviews: a retake', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  /** An attached interview, and a second attempt with an open question. */
  async function retaking(client: ApiClient) {
    fakeLlm().answer('interview', 'First?')
    await saveGuide()
    const user = await createUser()
    const old = await taken(user, { answer: 'The OLD answer of mine.' })
    const oldCard = await card(old)
    const set = await applied(user)
    await open(client, user)
    const next = await mine(user).where('status', 'invited').firstOrFail()
    const url = `/interviews/${next.id}`
    await send(client, user, 'post', `${url}/start`, { consent: true, terms: INTERVIEW_TERMS })
    await client.post(`${url}/next`).withCsrfToken().loginAs(user)
    await next.refresh()
    /** The last answer when the time is up, which ends it. */
    const finish = async (body: string) => {
      await next.merge({ questionOpenedAt: DateTime.now().minus({ minutes: 30 }) }).save()
      await send(client, user, 'post', `${url}/answers`, { question: 0, body })
      await next.refresh()
    }
    return { ...set, user, old, oldCard, next, url, finish }
  }

  const ids = (seen: { interviews: Shown[] }) => seen.interviews.map(({ id }) => id)

  test('the team reads the old one until the new one is over, and then only the new one', async ({
    client,
    assert,
  }) => {
    const { owner, company, application, old, oldCard, next, finish } = await retaking(client)
    await InterviewScoreCorrection.create({
      scorecardId: oldCard.id,
      companyId: company.id,
      topic: 0,
      score: 2,
      correctedAt: DateTime.now(),
    })
    // An attempt under way is not even hinted at.
    const during = await teamSees(client, owner, application)
    assert.deepEqual(ids(during), [old.id])
    assert.notInclude(during.text, 'First?')

    await finish('The NEW answer.')
    assert.equal(next.endReason, 'time')
    const after = await teamSees(client, owner, application)
    assert.deepEqual(ids(after), [next.id])
    assert.include(after.text, 'The NEW answer.')
    assert.notInclude(after.text, 'The OLD answer')
    assert.isNull(after.interviews[0].scorecard?.card ?? null)

    // It is gone, and not only hidden.
    assert.isNull(await Interview.find(old.id))
    assert.lengthOf(await InterviewMessage.query().where('interview_id', old.id), 0)
    assert.isNull(await InterviewScorecard.find(oldCard.id))
    assert.lengthOf(await InterviewScoreCorrection.all(), 0)
  })

  test('a page from before the retake cannot correct the new one', async ({ client, assert }) => {
    const { owner, application, old, next, finish } = await retaking(client)
    await finish('The NEW answer.')
    await card(next)

    const page = `/employer/applications/${application.id}`
    const correct = (id: number) =>
      send(client, owner, 'put', `${page}/general-interviews/${id}/topics/0`, { score: 1 })
    const stale = await correct(old.id)
    const unknown = await correct(999_999)
    // The same words as for something that never was there.
    assert.include(stale.flashMessage('error'), 'out of date')
    assert.equal(stale.flashMessage('error'), unknown.flashMessage('error'))
    assert.lengthOf(await InterviewScoreCorrection.all(), 0)
    await correct(next.id)
    assert.lengthOf(await InterviewScoreCorrection.all(), 1)
  })

  test('one that breaks off leaves the old one where it is', async ({ client, assert }) => {
    const { user, url, owner, application, old, next } = await retaking(client)
    await send(client, user, 'post', `${url}/answers`, { question: 0, body: 'Not much.' })
    await next.refresh()
    await next.merge({ expiresAt: DateTime.now().minus({ minutes: 1 }) }).save()
    await closeOverdueInterviews()
    await next.refresh()
    assert.equal(next.endReason, 'abandoned')
    assert.deepEqual(ids(await teamSees(client, owner, application)), [old.id])
    // Nobody sees it, so no model reads it. The old one has its card.
    assert.equal(await scoreFinishedInterviews(), 0)
    assert.isNull(await InterviewScorecard.findBy('interviewId', next.id))
  })

  test('a closed application does not get anything new', async ({ client, assert }) => {
    const user = await createUser()
    const old = await taken(user)
    const { owner, application } = await applied(user)
    const change = async (status: Application['status']) => {
      await ApplicationStatusChange.create({ applicationId: application.id, toStatus: status })
      await application.merge({ status }).save()
    }
    await change('rejected')
    assert.deepEqual(ids(await teamSees(client, owner, application)), [old.id])

    await old.delete()
    const fresh = await taken(user, { finishedAt: DateTime.now().plus({ minutes: 1 }) })
    assert.deepEqual(ids(await teamSees(client, owner, application)), [])
    // The candidate sees that, the team does not.
    const own = await client.get(`/applications/${application.id}`).withInertia().loginAs(user)
    const [row] = own.inertiaProps.generalInterviews as object[]
    assert.deepInclude(row, { attached: true, shown: false })

    await change('reviewing')
    assert.deepEqual(ids(await teamSees(client, owner, application)), [fresh.id])
  })
})

test.group('General interviews: attaching', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('with a new application, only what is ticked', async ({ client, assert }) => {
    mail.fake()
    fakeLlm()
    const user = await createUser()
    await taken(user)
    await taken(user, { field: 'data' })
    const { company, owner } = await createCompany()
    const pdf = Buffer.from('%PDF-1.4\n%%EOF')
    const apply = async (fields: string[]) => {
      const job = await createJob(company)
      const request = client
        .post(`${job.path}/apply`)
        .file('cv', pdf, { filename: 'cv.pdf', contentType: 'application/pdf' })
        .withCsrfToken()
        .loginAs(user)
        .redirects(0)
      for (const [index, field] of fields.entries()) {
        request.field(`generalInterviews[${index}]`, field)
      }
      const response = await request
      return { response, application: await Application.findBy('jobId', job.id) }
    }
    const advert = await createJob(company)
    const form = await client.get(`${advert.path}/apply`).withInertia().loginAs(user)
    const choices = form.inertiaProps.generalInterviews as Array<{ field: string }>
    assert.deepEqual(
      choices.map(({ field }) => field),
      ['backend', 'data']
    )

    const without = await apply([])
    const nothing = await teamSees(client, owner, without.application!)
    assert.deepEqual(nothing.interviews, [])

    const one = await apply(['data'])
    const { interviews } = await teamSees(client, owner, one.application!)
    assert.lengthOf(interviews, 1)

    const missing = await apply(['support'])
    assert.isNull(missing.application)
  })

  test('after six months it stays where it is and goes nowhere new', async ({ client, assert }) => {
    const user = await createUser()
    await taken(user, { finishedAt: DateTime.now().minus({ months: 6, days: 1 }) })
    const before = await applied(user)
    const { interviews } = await teamSees(client, before.owner, before.application)
    assert.isFalse(interviews[0].valid)

    const after = await applied(user, { attached: false })
    const url = `/applications/${after.application.id}/general-interviews/backend`
    const refused = await send(client, user, 'post', url)
    assert.include(refused.flashMessage('error'), 'no valid interview')
    const seen = await teamSees(client, after.owner, after.application)
    assert.deepEqual(seen.interviews, [])
  })

  test('only to an open application of their own', async ({ client, assert }) => {
    const user = await createUser()
    await taken(user)
    const other = await applied(await createUser(), { attached: false })
    const theirs = `/applications/${other.application.id}/general-interviews/backend`
    for (const method of ['post', 'delete'] as const) {
      const foreign = await send(client, user, method, theirs)
      foreign.assertStatus(404)
    }

    const closed = await applied(user, { attached: false, status: 'withdrawn' })
    const url = `/applications/${closed.application.id}/general-interviews/backend`
    const refused = await send(client, user, 'post', url)
    assert.include(refused.flashMessage('error'), 'closed')
    assert.lengthOf(await db.from('application_general_interviews'), 0)
  })

  test('deleting takes it off everywhere, also for one that is taken later', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    await taken(user)
    const { owner, application } = await applied(user)
    await send(client, user, 'delete', '/profile/interviews/backend')
    const deleted = await teamSees(client, owner, application)
    assert.deepEqual(deleted.interviews, [])
    await taken(user)
    const later = await teamSees(client, owner, application)
    assert.deepEqual(later.interviews, [])
  })

  test('not for a company on hold', async ({ client, assert }) => {
    const user = await createUser()
    await taken(user)
    const { owner, application, company } = await applied(user)
    await company.merge({ suspendedAt: DateTime.now() }).save()
    const { interviews } = await teamSees(client, owner, application)
    assert.deepEqual(interviews, [])
  })
})

test.group('General interviews: several companies', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('each has corrections of its own, and nobody replaces the suggestions', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    const interview = await taken(user)
    await card(interview)
    const one = await applied(user)
    const two = await applied(user)
    const url = (application: Application) =>
      `/employer/applications/${application.id}/general-interviews/${interview.id}`

    await send(client, one.owner, 'put', `${url(one.application)}/topics/0`, {
      score: 1,
      reason: 'WHISPER about them',
    })
    const other = await teamSees(client, two.owner, two.application)
    assert.notInclude(other.text, 'WHISPER')
    assert.isNull(other.interviews[0].scorecard!.card!.topics[0].correction)

    await send(client, two.owner, 'put', `${url(two.application)}/topics/0`, { score: 5 })
    await send(client, two.owner, 'delete', `${url(two.application)}/topics/0`)
    const first = await teamSees(client, one.owner, one.application)
    assert.equal(first.interviews[0].scorecard!.card!.topics[0].correction!.score, 1)

    // The log of the company has it, without the reason and only its own.
    const log = await AuditLog.query().where('company_id', one.company.id)
    assert.lengthOf(log, 1)
    assert.notInclude(JSON.stringify(log[0].meta), 'WHISPER')

    // Asking for another card changes nothing.
    const llm = fakeLlm()
    const before = await InterviewScorecard.findByOrFail('interviewId', interview.id)
    await send(client, one.owner, 'post', url(one.application), {
      replaces: before.scoredAt!.toISO(),
    })
    assert.lengthOf(llm.calls, 0)
    const after = await InterviewScorecard.findByOrFail('interviewId', interview.id)
    assert.isNull(after.runToken)
  })

  test('through the application of another company, or without one, there is no way in', async ({
    client,
    assert,
  }) => {
    fakeLlm()
    const user = await createUser()
    const interview = await taken(user)
    await card(interview)
    const one = await applied(user)
    const two = await applied(user, { attached: false })
    const url = (application: Application) =>
      `/employer/applications/${application.id}/general-interviews/${interview.id}`

    for (const [method, path] of [
      ['post', ''],
      ['put', '/topics/0'],
      ['delete', '/topics/0'],
    ] as const) {
      const body = { score: 1 }
      const foreign = await send(client, two.owner, method, url(one.application) + path, body)
      foreign.assertStatus(404)
      const unattached = await send(client, two.owner, method, url(two.application) + path, body)
      assert.include(unattached.flashMessage('error'), 'out of date')
    }
    assert.lengthOf(await InterviewScoreCorrection.all(), 0)
    const page = await teamSees(client, two.owner, two.application)
    assert.notInclude(page.text, LONG)
  })

  test('everything goes with the account', async ({ client, assert }) => {
    const user = await createUser()
    const interview = await taken(user)
    const scores = await card(interview)
    const { owner, application, company } = await applied(user)
    await InterviewScoreCorrection.create({
      scorecardId: scores.id,
      companyId: company.id,
      topic: 0,
      score: 2,
      correctedAt: DateTime.now(),
    })
    await deleteAccount(user)
    for (const table of [
      'interviews',
      'interview_messages',
      'interview_scorecards',
      'interview_score_corrections',
      'general_interview_attempts',
      'application_general_interviews',
    ]) {
      assert.lengthOf(await db.from(table), 0, table)
    }
    const { interviews } = await teamSees(client, owner, application)
    assert.deepEqual(interviews, [])
  })
})

test.group('General interviews: the talent pool', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('mentions a valid one, only when the candidate allows it', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await createJob(company)
    const user = await createUser()
    await addSkill(user.id, { name: 'Go' })
    await switchOn(user)
    const interview = await taken(user)
    const { publicId } = await TalentProfile.findOrFail(user.id)
    const seen = async () => {
      const page = await client.get(`/employer/talent/${publicId}`).withInertia().loginAs(owner)
      page.assertStatus(200)
      assert.notInclude(JSON.stringify(page.inertiaProps), LONG)
      return (page.inertiaProps.candidate as { generalInterviews: string[] }).generalInterviews
    }
    assert.deepEqual(await seen(), [])

    const settings = { showEmployers: false, showInterviews: true }
    await send(client, user, 'put', '/profile/visibility', settings)
    assert.deepEqual(await seen(), ['Backend development'])
    // A form from before the box leaves it alone.
    await saveTalentSettings(user, { country: null, showEmployers: false })
    assert.deepEqual(await seen(), ['Backend development'])

    await interview.merge({ finishedAt: DateTime.now().minus({ months: 7 }) }).save()
    assert.deepEqual(await seen(), [])
  })
})

test.group('General interviews: the guides', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('every change of the content is a version, and nobody overwrites another', async ({
    client,
    assert,
  }) => {
    fakeLlm()
    const admin = await createUser({ role: 'admin' })
    const url = '/admin/interviews/backend'
    const save = (base: number, overrides = {}) =>
      send(client, admin, 'put', url, { ...content, enabled: true, base, ...overrides })
    const versions = () =>
      GeneralInterviewGuide.query().where('field', 'backend').orderBy('version')

    const page = await client.get(url).withInertia().loginAs(admin)
    assert.equal(page.inertiaProps.version, 0)
    await save(0)
    // The same again, switched off.
    await save(1, { enabled: false })
    const [first, ...none] = await versions()
    assert.lengthOf(none, 0)
    assert.isFalse(first.enabled)

    await save(1, { minutes: 45 })
    const stale = await save(1, { minutes: 60 })
    assert.include(stale.flashMessage('error'), 'Somebody else')
    const all = await versions()
    assert.deepEqual(
      all.map(({ version, minutes }) => [version, minutes]),
      [
        [1, 30],
        [2, 45],
      ]
    )

    await save(2, { maxQuestions: 3, topics: [...content.topics, content.topics[0]] })
    assert.lengthOf(await versions(), 2)
    const actions = await AuditLog.query().where('action', 'admin.interview_guide')
    assert.lengthOf(actions, 3)
  })

  test('are for admins only, and an unknown field is not found', async ({ client }) => {
    const { owner } = await createCompany()
    for (const user of [owner, await createUser()]) {
      for (const path of ['', '/backend']) {
        const page = await client.get(`/admin/interviews${path}`).loginAs(user)
        page.assertStatus(404)
      }
      const put = await send(client, user, 'put', '/admin/interviews/backend', content)
      put.assertStatus(404)
    }
    const admin = await createUser({ role: 'admin' })
    const unknown = await client.get('/admin/interviews/toString').loginAs(admin)
    unknown.assertStatus(404)
  })
})
