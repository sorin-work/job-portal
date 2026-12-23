import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { setTimeout as sleep } from 'node:timers/promises'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import Application from '#models/application'
import AuditLog from '#models/audit_log'
import Company from '#models/company'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import InterviewMessage from '#models/interview_message'
import type Job from '#models/job'
import User from '#models/user'
import InterviewInvitationNotification from '#mails/interview_invitation_notification'
import InterviewUpdateNotification from '#mails/interview_update_notification'
import {
  closeOverdueInterviews,
  findForCandidate,
  interviewTranscript,
  saveAnswer,
  takeTurn,
} from '#services/interview_service'
import { LlmFailed, setLlmStandIn } from '#services/llm/index'
import { INTERVIEW_ANSWER_MAX, maxTurns } from '#domain/interview'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  fakeLlm,
} from '#tests/helpers'

const LONG = 'I built the booking service with two colleagues and ran it for three years.'

function createGuide(job: Job, overrides: Partial<InterviewGuide> = {}) {
  return InterviewGuide.create({
    jobId: job.id,
    enabled: true,
    inviteEveryone: false,
    introduction: 'Welcome!',
    topics: [
      { title: 'Topic one', lookFor: 'SECRET one' },
      { title: 'Topic two', lookFor: 'SECRET two' },
      { title: 'Topic three', lookFor: null },
    ],
    minutes: 30,
    maxQuestions: 9,
    ...overrides,
  })
}

/** A company, an advert with a guide, and an applicant with an invitation. */
async function invited(overrides: Partial<Interview> = {}) {
  const { company, owner } = await createCompany()
  const job = await createJob(company)
  const guide = await createGuide(job)
  const candidate = await createUser({ fullName: 'Ana Pop', email: `ana-${Date.now()}@x.example` })
  const application = await createApplication(job, candidate)
  const interview = await Interview.create({
    applicationId: application.id,
    invitedById: owner.id,
    status: 'invited',
    expiresAt: DateTime.now().plus({ days: 14 }),
    ...overrides,
  })
  return { company, owner, job, guide, candidate, application, interview }
}

/** The same, started, with the first question open. */
async function running(overrides: Partial<Interview> = {}) {
  const set = await invited()
  const now = DateTime.now()
  set.interview.merge({
    status: 'active',
    guide: set.guide.copy(),
    consentedAt: now,
    startedAt: now,
    questionOpenedAt: now,
    ...overrides,
  })
  await set.interview.save()
  await InterviewMessage.create({
    interviewId: set.interview.id,
    position: 0,
    role: 'interviewer',
    topic: 0,
    followUp: false,
    body: 'First question?',
  })
  return set
}

const good = (next: string | null) => ({ vague: false, followUp: '', ...(next ? { next } : {}) })
const vague = (followUp: string, next = 'Unused?') => ({ vague: true, followUp, next })

type PageProps = {
  interview: {
    status: string
    block: string | null
    question: { position: number; body: string; number: number } | null
    paused: boolean
    waiting: boolean
    secondsLeft: number
    answered: Array<{ question: string; answer: string }>
    topics: string[]
  }
}

test.group('Interviews: the candidate', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('a whole interview, from the consent to the email to the team', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const { interview, candidate, owner, application } = await invited()
    const url = `/interviews/${interview.id}`
    const page = async () => {
      const response = await client.get(url).withInertia().loginAs(candidate)
      return (response.inertiaProps as PageProps).interview
    }
    const next = () => client.post(`${url}/next`).withCsrfToken().loginAs(candidate)
    const answer = (question: number, body: string) =>
      client
        .post(`${url}/answers`)
        .json({ question, body })
        .withCsrfToken()
        .loginAs(candidate)
        .redirects(0)

    const llm = fakeLlm()
    llm.answer(
      'interview',
      'Question: What did you build?',
      vague('Which part was yours?'),
      good('How did you work with others?'),
      good('What was hard?'),
      good(null)
    )

    const before = await page()
    assert.equal(before.status, 'invited')
    assert.isNull(before.question)
    assert.deepEqual(before.topics, ['Topic one', 'Topic two', 'Topic three'])

    await client
      .post(`${url}/start`)
      .json({ consent: true })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    await interview.refresh()
    assert.equal(interview.status, 'active')
    assert.isNotNull(interview.consentedAt)
    assert.lengthOf(interview.guide!.topics, 3)
    assert.lengthOf(llm.calls, 0)

    const first = await next()
    first.assertStatus(200)
    const opened = await page()
    assert.deepInclude(opened.question!, { position: 0, number: 1, body: 'What did you build?' })

    await answer(0, 'Things.')
    const saved = await page()
    assert.isNull(saved.question)
    assert.deepEqual(saved.answered, [{ question: 'What did you build?', answer: 'Things.' }])

    await next()
    const deeper = await page()
    assert.equal(deeper.question!.body, 'Which part was yours?')
    await answer(2, LONG)
    await next()
    await answer(4, LONG)
    await next()
    await answer(6, LONG)
    await next()

    await interview.refresh()
    assert.equal(interview.status, 'finished')
    assert.equal(interview.endReason, 'complete')
    assert.isNotNull(interview.finishedAt)
    assert.equal(interview.model, 'fake-model')
    assert.isNull(interview.turnToken)

    const transcript = await interviewTranscript(interview.id)
    assert.deepEqual(
      transcript!.exchanges.map(({ topic, followUp, question }) => [topic, followUp, question]),
      [
        [0, false, 'What did you build?'],
        [0, true, 'Which part was yours?'],
        [1, false, 'How did you work with others?'],
        [2, false, 'What was hard?'],
      ]
    )
    assert.equal(transcript!.exchanges[1].answer, LONG)
    assert.equal(transcript!.topics[0].lookFor, 'SECRET one')

    // Nothing the model got tells who this is or what the team is after.
    for (const call of llm.calls) {
      for (const secret of [
        'SECRET',
        candidate.fullName,
        candidate.email,
        'I would like this job',
      ]) {
        assert.notInclude(call.prompt, secret)
      }
    }
    mails.assertQueuedCount(InterviewUpdateNotification, 1)
    mails.assertQueued(InterviewUpdateNotification, (sent) => {
      sent.message.assertTextIncludes(`/employer/applications/${application.id}`)
      return sent.message.hasTo(owner.email) && sent.event === 'finished'
    })
  })

  test('nothing starts without the consent', async ({ client, assert }) => {
    fakeLlm()
    const { interview, candidate } = await invited()
    await client
      .post(`/interviews/${interview.id}/start`)
      .json({ consent: false })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    await interview.refresh()
    assert.equal(interview.status, 'invited')
    assert.isNull(interview.startedAt)
  })

  test('the page never holds what a good answer shows', async ({ client, assert }) => {
    fakeLlm()
    const waiting = await invited()
    const started = await running()
    for (const { interview, candidate } of [waiting, started]) {
      const response = await client.get(`/interviews/${interview.id}`).loginAs(candidate)
      response.assertStatus(200)
      assert.include(response.text(), 'Topic one')
      assert.notInclude(response.text(), 'SECRET')
    }
  })

  test("another candidate's interview is not found", async ({ client, assert }) => {
    const llm = fakeLlm()
    const { interview } = await running()
    const other = await createUser()
    const url = `/interviews/${interview.id}`
    const page = await client.get(url).loginAs(other)
    page.assertStatus(404)
    for (const action of ['start', 'answers', 'next', 'person']) {
      const response = await client
        .post(`${url}/${action}`)
        .json({ consent: true, question: 0, body: 'Mine now' })
        .withCsrfToken()
        .loginAs(other)
      response.assertStatus(404)
    }
    assert.lengthOf(llm.calls, 0)
    await interview.refresh()
    assert.equal(interview.status, 'active')
  })

  test('a failing model keeps the answer, and trying again goes on', async ({ client, assert }) => {
    const { interview, candidate } = await running()
    const url = `/interviews/${interview.id}`
    fakeLlm().answer('interview', new LlmFailed('timeout'), good('Second question?'))

    await client
      .post(`${url}/answers`)
      .json({ question: 0, body: LONG })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    const failed = await client.post(`${url}/next`).withCsrfToken().loginAs(candidate)
    failed.assertStatus(503)
    failed.assertBody({ error: 'The AI model took too long to answer. Please try again.' })

    const page = await client.get(url).withInertia().loginAs(candidate)
    const props = (page.inertiaProps as PageProps).interview
    assert.equal(props.answered[0].answer, LONG)
    assert.isNull(props.question)
    assert.isFalse(props.waiting)

    const again = await client.post(`${url}/next`).withCsrfToken().loginAs(candidate)
    again.assertStatus(200)
    const messages = await InterviewMessage.query().where('interview_id', interview.id)
    assert.lengthOf(messages, 3)
  })

  test('a model that cannot do JSON asks a plain question instead', async ({ assert }) => {
    const { interview, candidate } = await running()
    const llm = fakeLlm()
    llm.answer('interview', 'Hmm.', 'Still no JSON.', 'What about topic two?')
    await saveAnswer(await findForCandidate(candidate.id, interview.id), 0, LONG)
    await takeTurn(await findForCandidate(candidate.id, interview.id))

    const now = await findForCandidate(candidate.id, interview.id)
    assert.equal(now.messages.at(-1)!.body, 'What about topic two?')
    assert.equal(now.messages.at(-1)!.topic, 1)
    assert.equal(now.badVerdicts, 1)
    // The plain question is asked without the conversation that did not work.
    assert.notInclude(llm.calls[2].prompt, LONG)

    // The second time is enough: from then on it is only asked for questions.
    now.badVerdicts = 2
    await now.save()
    llm.answer('interview', 'And topic three?')
    await saveAnswer(await findForCandidate(candidate.id, interview.id), 2, LONG)
    await takeTurn(await findForCandidate(candidate.id, interview.id))
    assert.lengthOf(llm.calls, 4)
    assert.notInclude(llm.calls[3].prompt, '"vague"')
  })

  test('a model that refuses to go on after an answer does not end the interview', async ({
    assert,
  }) => {
    const { interview, candidate } = await running()
    fakeLlm().answer('interview', new LlmFailed('refused'), 'What about topic two?')
    await saveAnswer(await findForCandidate(candidate.id, interview.id), 0, 'Something awful')
    await takeTurn(await findForCandidate(candidate.id, interview.id))
    const now = await findForCandidate(candidate.id, interview.id)
    assert.equal(now.messages.at(-1)!.body, 'What about topic two?')
  })

  test('a model that always fails ends the interview at some point', async ({ assert }) => {
    const { mails } = mail.fake()
    const { interview, candidate, guide } = await running({
      questionOpenedAt: null,
      turnsTried: 0,
    })
    const llm = fakeLlm()
    await saveAnswer(await findForCandidate(candidate.id, interview.id), 0, LONG)
    interview.turnsTried = maxTurns(guide.maxQuestions)
    await interview.save()
    await takeTurn(await findForCandidate(candidate.id, interview.id))
    await interview.refresh()
    assert.lengthOf(llm.calls, 0)
    assert.equal(interview.endReason, 'technical')
    mails.assertQueued(InterviewUpdateNotification, (sent) => sent.event === 'unfinished')
  })

  test('the answer is only taken for the question that is open', async ({ client, assert }) => {
    fakeLlm()
    const { interview, candidate } = await running()
    const send = (question: number, body: string) =>
      client
        .post(`/interviews/${interview.id}/answers`)
        .json({ question, body })
        .withCsrfToken()
        .loginAs(candidate)
        .redirects(0)
    await send(0, 'First')
    await send(0, 'From the other tab')
    await send(5, 'Out of nowhere')
    const messages = await InterviewMessage.query()
      .where('interview_id', interview.id)
      .orderBy('position')
    assert.deepEqual(
      messages.map((m) => m.body),
      ['First question?', 'First']
    )
  })

  test('an empty or endless answer is refused and does not end up in the cookie', async ({
    client,
    assert,
  }) => {
    fakeLlm()
    const { interview, candidate } = await running()
    for (const body of ['   ', 'x'.repeat(INTERVIEW_ANSWER_MAX + 1)]) {
      const response = await client
        .post(`/interviews/${interview.id}/answers`)
        .json({ question: 0, body })
        .withCsrfToken()
        .loginAs(candidate)
        .redirects(0)
      response.assertStatus(302)
      assert.isString(response.flashMessage('error'))
      assert.notInclude(JSON.stringify(response.flashMessages()), 'xxxx')
    }
    assert.lengthOf(await InterviewMessage.query().where('interview_id', interview.id), 1)
  })

  test('an answer just after the time is up still counts and ends the interview', async ({
    assert,
  }) => {
    fakeLlm()
    const { interview, candidate } = await running({
      questionOpenedAt: DateTime.now().minus({ minutes: 30, seconds: 20 }),
    })
    await saveAnswer(await findForCandidate(candidate.id, interview.id), 0, 'Half a sen')
    const now = await findForCandidate(candidate.id, interview.id)
    assert.equal(now.status, 'finished')
    assert.equal(now.endReason, 'time')
    assert.equal(now.messages.at(-1)!.body, 'Half a sen')
    assert.equal(now.secondsUsed, 1800)
  })

  test('after the grace period reading it finds it finished, since the time was up', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    fakeLlm()
    const { interview, candidate } = await running({
      questionOpenedAt: DateTime.now().minus({ minutes: 40 }),
    })
    const send = await client
      .post(`/interviews/${interview.id}/answers`)
      .json({ question: 0, body: 'Too late' })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    send.assertFlashMessage('error', 'The time was up before this answer arrived.')
    await interview.refresh()
    assert.equal(interview.endReason, 'time')
    const minutesAgo = DateTime.now().diff(interview.finishedAt!, 'minutes').minutes
    assert.closeTo(minutesAgo, 10, 0.5)
    assert.lengthOf(await InterviewMessage.query().where('interview_id', interview.id), 1)

    await client.get(`/interviews/${interview.id}`).loginAs(candidate)
    mails.assertQueuedCount(InterviewUpdateNotification, 1)
  })

  test('the scheduler finishes what was left open, once', async ({ assert }) => {
    const { mails } = mail.fake()
    fakeLlm()
    const late = await running({ questionOpenedAt: DateTime.now().minus({ hours: 2 }) })
    const gone = await running({
      questionOpenedAt: null,
      expiresAt: DateTime.now().minus({ minutes: 1 }),
    })
    const fine = await running()
    assert.equal(await closeOverdueInterviews(), 2)
    assert.equal(await closeOverdueInterviews(), 0)
    for (const { interview } of [late, gone, fine]) await interview.refresh()
    assert.equal(late.interview.endReason, 'time')
    assert.equal(gone.interview.endReason, 'abandoned')
    assert.equal(fine.interview.status, 'active')
    mails.assertQueuedCount(InterviewUpdateNotification, 2)
  })

  test('an invitation that ran out cannot be started', async ({ client, assert }) => {
    fakeLlm()
    const { interview, candidate } = await invited({
      expiresAt: DateTime.now().minus({ hours: 1 }),
    })
    const response = await client
      .post(`/interviews/${interview.id}/start`)
      .json({ consent: true })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    assert.include(response.flashMessage('error'), 'has run out')
    await interview.refresh()
    assert.equal(interview.status, 'invited')
  })

  test('asking for a person, before and during, tells the team and changes nothing else', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    fakeLlm()
    for (const set of [await invited(), await running()]) {
      const { interview, candidate, application } = set
      for (let click = 0; click < 2; click++) {
        await client
          .post(`/interviews/${interview.id}/person`)
          .withCsrfToken()
          .loginAs(candidate)
          .redirects(0)
      }
      await interview.refresh()
      await application.refresh()
      assert.equal(interview.status, 'person')
      assert.isNotNull(interview.personRequestedAt)
      assert.equal(application.status, 'new')
      const page = await client
        .get(`/employer/applications/${application.id}`)
        .withInertia()
        .loginAs(set.owner)
      const { interviews } = page.inertiaProps as any
      assert.equal(interviews.interview.status, 'person')
      assert.isFalse(interviews.offer.canInvite)
    }
    mails.assertQueuedCount(InterviewUpdateNotification, 2)
    mails.assertQueued(InterviewUpdateNotification, (sent) => sent.event === 'person')
  })

  test('a question that arrives after the candidate left waits with its clock stopped', async ({
    client,
    assert,
  }) => {
    const { interview, candidate } = await running()
    fakeLlm().answer('interview', good('Second question?'))
    await saveAnswer(await findForCandidate(candidate.id, interview.id), 0, LONG)
    await takeTurn(await findForCandidate(candidate.id, interview.id), () => false)

    const url = `/interviews/${interview.id}`
    const away = await client.get(url).withInertia().loginAs(candidate)
    const props = (away.inertiaProps as PageProps).interview
    assert.isTrue(props.paused)
    // Reading ahead with the clock stopped would be an advantage.
    assert.isNull(props.question)
    assert.notInclude(JSON.stringify(away.inertiaProps), 'Second question?')

    await client.post(`${url}/next`).withCsrfToken().loginAs(candidate)
    const back = await client.get(url).withInertia().loginAs(candidate)
    assert.equal((back.inertiaProps as PageProps).interview.question!.body, 'Second question?')
  })
})

test.group('Interviews: what changes around them', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  const block = async (candidate: User, interview: Interview, client: any) => {
    const page = await client.get(`/interviews/${interview.id}`).withInertia().loginAs(candidate)
    return (page.inertiaProps as PageProps).interview.block
  }

  test('a withdrawn or rejected application has no interview any more: {$self}')
    .with(['withdrawn', 'rejected', 'hired'] as const)
    .run(async ({ client, assert }, status) => {
      const llm = fakeLlm()
      const { interview, candidate, application } = await running()
      application.status = status
      await application.save()
      assert.equal(await block(candidate, interview, client), 'closed')
      const answer = await client
        .post(`/interviews/${interview.id}/answers`)
        .json({ question: 0, body: LONG })
        .withCsrfToken()
        .loginAs(candidate)
        .redirects(0)
      assert.include(answer.flashMessage('error'), 'closed')
      const next = await client
        .post(`/interviews/${interview.id}/next`)
        .withCsrfToken()
        .loginAs(candidate)
      next.assertStatus(409)
      assert.lengthOf(await InterviewMessage.query().where('interview_id', interview.id), 1)
      assert.lengthOf(llm.calls, 0)
    })

  test('withdrawn while the model is writing: the late question is dropped', async ({ assert }) => {
    const { interview, candidate, application } = await running()
    await saveAnswerOf(interview, candidate)
    setLlmStandIn({
      available: () => true,
      answer: async () => {
        application.status = 'withdrawn'
        await application.save()
        return answerOf(good('Too late?'))
      },
    })
    try {
      await takeTurn(await findForCandidate(candidate.id, interview.id))
    } finally {
      setLlmStandIn(null)
    }
    assert.lengthOf(await InterviewMessage.query().where('interview_id', interview.id), 2)
  })

  test('a closed or expired advert changes nothing: {$self}')
    .with(['closed', 'expired'] as const)
    .run(async ({ client, assert }, status) => {
      fakeLlm()
      const { interview, candidate, job } = await invited()
      job.status = status
      await job.save()
      assert.isNull(await block(candidate, interview, client))
      await client
        .post(`/interviews/${interview.id}/start`)
        .json({ consent: true })
        .withCsrfToken()
        .loginAs(candidate)
        .redirects(0)
      await interview.refresh()
      assert.equal(interview.status, 'active')
    })

  test('a suspended company and a hidden advert put it on hold', async ({ client, assert }) => {
    fakeLlm()
    const suspended = await running()
    suspended.company.suspendedAt = DateTime.now()
    await suspended.company.save()
    const hidden = await running()
    hidden.job.hiddenAt = DateTime.now()
    await hidden.job.save()
    for (const { interview, candidate, application, owner } of [suspended, hidden]) {
      assert.equal(await block(candidate, interview, client), 'hold')
      const answer = await client
        .post(`/interviews/${interview.id}/answers`)
        .json({ question: 0, body: LONG })
        .withCsrfToken()
        .loginAs(candidate)
        .redirects(0)
      assert.include(answer.flashMessage('error'), 'on hold')
      await interview.delete()
      await client
        .post(`/employer/applications/${application.id}/interview`)
        .withCsrfToken()
        .loginAs(owner)
        .redirects(0)
      assert.isNull(await Interview.findBy('applicationId', application.id))
    }
  })

  test('a guide that is switched off stops what has not started only', async ({
    client,
    assert,
  }) => {
    fakeLlm()
    const waiting = await invited()
    const started = await running()
    for (const { guide } of [waiting, started]) {
      guide.enabled = false
      await guide.save()
    }
    assert.equal(await block(waiting.candidate, waiting.interview, client), 'off')
    assert.isNull(await block(started.candidate, started.interview, client))
    await client
      .post(`/interviews/${waiting.interview.id}/start`)
      .json({ consent: true })
      .withCsrfToken()
      .loginAs(waiting.candidate)
      .redirects(0)
    await waiting.interview.refresh()
    assert.equal(waiting.interview.status, 'invited')
  })

  test('a guide edited meanwhile: a running interview keeps its topics', async ({ assert }) => {
    const { interview, candidate, guide } = await running()
    guide.topics = [
      { title: 'Changed A', lookFor: null },
      { title: 'Changed B', lookFor: null },
      { title: 'Changed C', lookFor: null },
    ]
    await guide.save()
    const llm = fakeLlm().answer('interview', good('Second question?'))
    await saveAnswerOf(interview, candidate)
    await takeTurn(await findForCandidate(candidate.id, interview.id))
    assert.include(llm.calls[0].prompt, 'Topic two')
    assert.notInclude(llm.calls[0].prompt, 'Changed')
  })

  test('without a model nothing can start, and the page says so', async ({ client, assert }) => {
    fakeLlm({ available: false })
    const { interview, candidate, application, owner } = await invited()
    assert.equal(await block(candidate, interview, client), 'unavailable')
    await interview.delete()
    const page = await client
      .get(`/employer/applications/${application.id}`)
      .withInertia()
      .loginAs(owner)
    assert.isFalse((page.inertiaProps as any).interviews.offer.canInvite)
  })

  test('deleting the account removes the whole interview', async ({ client, assert }) => {
    fakeLlm()
    const { interview, candidate, application, owner } = await running()
    candidate.password = 'candidate-password'
    await candidate.save()
    await client
      .post('/account/delete')
      .form({ password: 'candidate-password' })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    assert.isNull(await User.find(candidate.id))
    assert.isNull(await Interview.find(interview.id))
    assert.lengthOf(await InterviewMessage.query().where('interview_id', interview.id), 0)
    const page = await client
      .get(`/employer/applications/${application.id}`)
      .withInertia()
      .loginAs(owner)
    const { interviews } = page.inertiaProps as any
    assert.isNull(interviews.interview)
    assert.isFalse(interviews.offer.canInvite)
  })

  test('an account deleted while the model is writing', async ({ assert }) => {
    const { interview, candidate } = await running()
    await saveAnswerOf(interview, candidate)
    const loaded = await findForCandidate(candidate.id, interview.id)
    setLlmStandIn({
      available: () => true,
      answer: async () => {
        await interview.delete()
        return answerOf(good('Anyone there?'))
      },
    })
    try {
      await takeTurn(loaded)
    } finally {
      setLlmStandIn(null)
    }
    assert.isNull(await Interview.find(interview.id))
  })
})

test.group('Interviews: the employer', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  const form = (overrides: object = {}) => ({
    enabled: true,
    inviteEveryone: false,
    introduction: 'Hello',
    topics: [
      { title: 'Your last API', lookFor: 'Numbers' },
      { title: 'Slow queries', lookFor: '' },
      { title: 'Teamwork' },
    ],
    minutes: 30,
    maxQuestions: 10,
    ...overrides,
  })

  test('saves the guide and it is in the activity log', async ({ client, assert }) => {
    fakeLlm()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const save = (body: object) =>
      client
        .put(`/employer/jobs/${job.id}/interview`)
        .json(body)
        .withCsrfToken()
        .loginAs(owner)
        .redirects(0)
    await save(form())
    const guide = await InterviewGuide.findByOrFail('jobId', job.id)
    assert.isTrue(guide.enabled)
    assert.deepEqual(guide.topics[1], { title: 'Slow queries', lookFor: null })
    assert.isNotNull(await AuditLog.findBy('action', 'interview.guide'))

    const tooFew = await save(form({ topics: [{ title: 'Only one' }] }))
    assert.property(tooFew.flashMessage('errorsBag'), 'topics')
    const crowded = await save(
      form({ topics: Array.from({ length: 5 }, () => ({ title: 'Topic' })), maxQuestions: 3 })
    )
    assert.property(crowded.flashMessage('errorsBag'), 'maxQuestions')
    await guide.refresh()
    assert.lengthOf(guide.topics, 3)
  })

  test('invites an applicant once', async ({ client, assert }) => {
    const { mails } = mail.fake()
    fakeLlm()
    const { interview, application, owner, candidate } = await invited()
    await interview.delete()
    const invite = () =>
      client
        .post(`/employer/applications/${application.id}/interview`)
        .withCsrfToken()
        .loginAs(owner)
        .redirects(0)
    await invite()
    const second = await invite()
    second.assertFlashMessage('error', 'This applicant was invited already.')
    const created = await Interview.findByOrFail('applicationId', application.id)
    assert.equal(created.invitedById, owner.id)
    await application.refresh()
    assert.equal(application.status, 'new')
    mails.assertQueuedCount(InterviewInvitationNotification, 1)
    mails.assertQueued(InterviewInvitationNotification, (sent) => {
      sent.message.assertTextIncludes(`/interviews/${created.id}`)
      sent.message.assertTextIncludes('computer program')
      return sent.message.hasTo(candidate.email)
    })
    assert.isNotNull(await AuditLog.findBy('action', 'interview.invite'))
  })

  test('invites again after an invitation ran out, and lets a stopped one go on', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const llm = fakeLlm()
    const expired = await invited({ expiresAt: DateTime.now().minus({ days: 1 }) })
    const stopped = await running({ questionOpenedAt: DateTime.now().minus({ hours: 3 }) })
    for (const { application, owner } of [expired, stopped]) {
      await client
        .post(`/employer/applications/${application.id}/interview`)
        .withCsrfToken()
        .loginAs(owner)
        .redirects(0)
    }
    await expired.interview.refresh()
    assert.equal(expired.interview.status, 'invited')
    assert.isTrue(expired.interview.expiresAt > DateTime.now())

    const { interview, candidate } = stopped
    const url = `/interviews/${interview.id}`
    const paused = await client.get(url).withInertia().loginAs(candidate)
    assert.isTrue((paused.inertiaProps as PageProps).interview.paused)
    await client.post(`${url}/next`).withCsrfToken().loginAs(candidate)
    const back = await client.get(url).withInertia().loginAs(candidate)
    const props = (back.inertiaProps as PageProps).interview
    assert.equal(props.question!.body, 'First question?')
    assert.isAbove(props.secondsLeft, 1790)
    assert.lengthOf(llm.calls, 0)
  })

  test('everyone who applies is invited when the guide says so', async ({ client, assert }) => {
    const { mails } = mail.fake()
    fakeLlm()
    const { company } = await createCompany()
    const [open, quiet] = [await createJob(company), await createJob(company)]
    await createGuide(open, { inviteEveryone: true })
    await createGuide(quiet, { inviteEveryone: true, enabled: false })
    const candidate = await createUser()
    const cv = Buffer.from('%PDF-1.4\n%%EOF\n')
    for (const job of [open, quiet]) {
      await client
        .post(`${job.path}/apply`)
        .file('cv', cv, { filename: 'cv.pdf', contentType: 'application/pdf' })
        .withCsrfToken()
        .loginAs(candidate)
        .redirects(0)
    }
    const applications = await Application.query().where('candidate_id', candidate.id).orderBy('id')
    assert.lengthOf(applications, 2)
    const interview = await Interview.findByOrFail('applicationId', applications[0].id)
    assert.isNull(interview.invitedById)
    assert.isNull(await Interview.findBy('applicationId', applications[1].id))
    mails.assertQueuedCount(InterviewInvitationNotification, 1)

    const list = await client.get('/applications').withInertia().loginAs(candidate)
    const rows = (list.inertiaProps as any).applications
    assert.sameMembers(
      rows.map((row: any) => row.interviewId),
      [interview.id, null]
    )
  })

  test('the team reads the transcript when it is over; nobody else, and not in the CSV', async ({
    client,
    assert,
  }) => {
    fakeLlm()
    const { company, interview, application, job, candidate } = await running()
    const member = await addMember(company)
    const transcript = async () => {
      const page = await client
        .get(`/employer/applications/${application.id}`)
        .withInertia()
        .loginAs(member)
      return (page.inertiaProps as any).interviews.interview
    }
    const before = await transcript()
    assert.isNull(before.topics)

    await InterviewMessage.create({
      interviewId: interview.id,
      position: 1,
      role: 'candidate',
      topic: 0,
      followUp: false,
      body: 'My private story',
    })
    interview.merge({ status: 'finished', endReason: 'complete', finishedAt: DateTime.now() })
    await interview.save()
    const { topics } = await transcript()
    assert.deepEqual(topics[0].exchanges, [
      { question: 'First question?', answer: 'My private story', followUp: false },
    ])
    assert.equal(topics[0].lookFor, 'SECRET one')
    assert.lengthOf(topics[2].exchanges, 0)

    const stranger = await createCompany()
    for (const path of [`applications/${application.id}`, `jobs/${job.id}/interview`]) {
      const response = await client.get(`/employer/${path}`).loginAs(stranger.owner)
      response.assertStatus(404)
    }
    const candidatePage = await client
      .get(`/employer/applications/${application.id}`)
      .loginAs(candidate)
    candidatePage.assertStatus(403)

    const csv = await client.get(`/employer/jobs/${job.id}/applicants.csv`).loginAs(member)
    assert.include(csv.text(), 'Ana Pop')
    assert.notInclude(csv.text(), 'private story')
  })

  test('another company can neither change the guide, try it nor invite', async ({
    client,
    assert,
  }) => {
    const llm = fakeLlm()
    const { interview, application, job, guide } = await invited()
    await interview.delete()
    const { owner: stranger } = await createCompany()
    const put = await client
      .put(`/employer/jobs/${job.id}/interview`)
      .json(form())
      .withCsrfToken()
      .loginAs(stranger)
    put.assertStatus(404)
    for (const path of [
      `jobs/${job.id}/interview/trial`,
      `applications/${application.id}/interview`,
    ]) {
      const response = await client
        .post(`/employer/${path}`)
        .json({ exchanges: [] })
        .withCsrfToken()
        .loginAs(stranger)
      response.assertStatus(404)
    }
    await guide.refresh()
    assert.equal(guide.topics[0].title, 'Topic one')
    assert.isNull(await Interview.findBy('applicationId', application.id))
    assert.lengthOf(llm.calls, 0)
  })

  test('a trial run asks like the real thing and stores nothing', async ({ client, assert }) => {
    fakeLlm().answer('interview', 'Hello, what did you build?', vague('Say more?'), good(null))
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    await createGuide(job)
    const page = await client.get(`/employer/jobs/${job.id}/interview/trial`).loginAs(owner)
    page.assertStatus(200)
    const turn = (exchanges: object[]) =>
      client
        .post(`/employer/jobs/${job.id}/interview/trial`)
        .header('accept', 'application/json')
        .json({ exchanges })
        .withCsrfToken()
        .loginAs(owner)
    const first = await turn([])
    first.assertBody({
      question: { topic: 0, followUp: false, body: 'Hello, what did you build?' },
    })
    const said = { followUp: false, question: 'Q?', answer: 'A thing' }
    const second = await turn([{ topic: 0, ...said }])
    second.assertBody({ question: { topic: 0, followUp: true, body: 'Say more?' } })
    const last = await turn([0, 1, 2].map((topic) => ({ topic, ...said })))
    last.assertBody({ question: null })

    assert.lengthOf(await Interview.all(), 0)
    assert.lengthOf(await Application.all(), 0)
  })

  test('a copy of an advert has the same guide', async ({ client, assert }) => {
    fakeLlm()
    const { job, owner, company } = await invited()
    await client
      .post(`/employer/jobs/${job.id}/duplicate`)
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)
    const guides = await InterviewGuide.query().whereHas('job', (q) =>
      q.where('company_id', company.id)
    )
    assert.lengthOf(guides, 2)
    assert.deepEqual(guides[0].topics, guides[1].topics)
  })
})

/**
 * Two requests at once need two connections, so these tests commit and clean
 * up after themselves.
 */
test.group('Interviews: at the same time', (group) => {
  const companies: Company[] = []
  const users: User[] = []
  group.each.teardown(async () => {
    setLlmStandIn(null)
    for (const company of companies.splice(0)) {
      // They outlive the company.
      await db.from('llm_calls').where('company_id', company.id).delete()
      await company.delete()
    }
    for (const user of users.splice(0)) await user.delete()
  })

  async function committed() {
    const set = await running()
    companies.push(set.company)
    users.push(set.owner, set.candidate)
    return set
  }

  test('a double click stores one answer', async ({ client, assert }) => {
    fakeLlm()
    const { interview, candidate } = await committed()
    await Promise.all(
      [1, 2, 3, 4].map((click) =>
        client
          .post(`/interviews/${interview.id}/answers`)
          .json({ question: 0, body: `Click ${click}` })
          .withCsrfToken()
          .loginAs(candidate)
          .redirects(0)
      )
    )
    const messages = await InterviewMessage.query().where('interview_id', interview.id)
    assert.lengthOf(messages, 2)
  })

  test('two tabs get one question from one call, and no lock is held meanwhile', async ({
    client,
    assert,
  }) => {
    const { interview, candidate } = await committed()
    await saveAnswerOf(interview, candidate)
    let calls = 0
    let waitingSeen = false
    setLlmStandIn({
      available: () => true,
      answer: async () => {
        calls += 1
        await sleep(300)
        // Would wait for ever if the row were locked.
        const page = await client
          .get(`/interviews/${interview.id}`)
          .withInertia()
          .loginAs(candidate)
        waitingSeen = (page.inertiaProps as PageProps).interview.waiting
        await Interview.query().where('id', interview.id).update({ updated_at: new Date() })
        return answerOf(good('Second question?'))
      },
    })
    const responses = await Promise.all(
      [1, 2, 3].map(() =>
        client.post(`/interviews/${interview.id}/next`).withCsrfToken().loginAs(candidate)
      )
    )
    for (const response of responses) response.assertStatus(200)
    assert.equal(calls, 1)
    assert.isTrue(waitingSeen)
    assert.lengthOf(await InterviewMessage.query().where('interview_id', interview.id), 3)
  })

  test('a claim left by a crash is taken over, and the old one cannot write any more', async ({
    assert,
  }) => {
    const { interview, candidate } = await committed()
    await saveAnswerOf(interview, candidate)
    const load = () => findForCandidate(candidate.id, interview.id)
    let release = () => {}
    const slow = new Promise<void>((resolve) => (release = resolve))
    let call = 0
    setLlmStandIn({
      available: () => true,
      answer: async () => {
        call += 1
        if (call > 1) return answerOf(good('From the second?'))
        await slow
        return answerOf(good('From the first?'))
      },
    })
    const first = takeTurn(await load())
    while (call === 0) await sleep(10)
    await takeTurn(await load())
    assert.equal(call, 1)

    // The first is not heard of any more.
    await Interview.query()
      .where('id', interview.id)
      .update({ turn_alive_at: DateTime.now().minus({ minutes: 5 }).toJSDate() })
    await takeTurn(await load())
    release()
    await first

    const messages = await InterviewMessage.query()
      .where('interview_id', interview.id)
      .orderBy('position')
    assert.lengthOf(messages, 3)
    assert.equal(messages[2].body, 'From the second?')
  })
})

async function saveAnswerOf(interview: Interview, candidate: User) {
  await saveAnswer(await findForCandidate(candidate.id, interview.id), 0, LONG)
}

function answerOf(value: object) {
  return {
    text: JSON.stringify(value),
    truncated: false,
    usage: { inputTokens: null, outputTokens: null },
  }
}
