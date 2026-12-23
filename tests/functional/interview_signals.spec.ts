import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import Interview from '#models/interview'
import InterviewAnswerSignal from '#models/interview_answer_signal'
import InterviewGuide from '#models/interview_guide'
import InterviewMessage from '#models/interview_message'
import type User from '#models/user'
import { interviewTranscript } from '#services/interview_service'
import { deleteAccount } from '#services/account_deletion'
import { setLlmStandIn } from '#services/llm/index'
import { INTERVIEW_TERMS } from '#domain/interview'
import type { AnswerSignals } from '#domain/interview_signals'
import {
  createApplication,
  createCompany,
  createJob,
  createUser,
  fakeLlm,
  scoreFinishedInterviews,
} from '#tests/helpers'

const ANSWER = 'I built the booking service with two colleagues and ran it for three years.'
const SENT = { firstTextSeconds: 7, pastedCharacters: 61, timesAway: 23 }

/** An interview with its first question open for a minute. */
async function running(overrides: Partial<Interview> = {}) {
  const { company, owner } = await createCompany()
  const job = await createJob(company)
  const guide = await InterviewGuide.create({
    jobId: job.id,
    enabled: true,
    inviteEveryone: false,
    introduction: null,
    topics: ['One', 'Two', 'Three'].map((title) => ({ title, lookFor: null })),
    minutes: 30,
    maxQuestions: 9,
  })
  const candidate = await createUser({ fullName: 'Ana Pop' })
  const application = await createApplication(job, candidate, 'reviewing')
  const now = DateTime.now()
  const interview = await Interview.create({
    applicationId: application.id,
    status: 'active',
    guide: guide.copy(),
    termsVersion: INTERVIEW_TERMS,
    expiresAt: now.plus({ days: 1 }),
    consentedAt: now,
    startedAt: now,
    questionOpenedAt: now.minus({ seconds: 60 }),
    ...overrides,
  })
  await InterviewMessage.create({
    interviewId: interview.id,
    position: 0,
    role: 'interviewer',
    topic: 0,
    followUp: false,
    body: 'What did you build?',
  })
  return { company, owner, job, candidate, application, interview }
}

const messagesOf = (interview: Interview) =>
  InterviewMessage.query().where('interview_id', interview.id).orderBy('position')

type CandidatePage = {
  interview: {
    records: boolean
    answered: Array<{ question: string; answer: string; signals?: AnswerSignals }>
  }
}
type TeamPage = {
  interviews: {
    interview: {
      records: boolean
      topics: Array<{ exchanges: Array<{ signals?: AnswerSignals }> }> | null
    }
  }
}

test.group('Interview signals', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => {
    mail.restore()
    setLlmStandIn(null)
  })

  const answer = (client: any, interview: Interview, candidate: User, body: object) =>
    client
      .post(`/interviews/${interview.id}/answers`)
      .json({ question: 0, body: ANSWER, ...body })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
  const candidatePage = async (client: any, interview: Interview, candidate: User) => {
    const page = await client.get(`/interviews/${interview.id}`).withInertia().loginAs(candidate)
    return (page.inertiaProps as CandidatePage).interview
  }
  const teamPage = async (client: any, applicationId: number, owner: User) => {
    const page = await client
      .get(`/employer/applications/${applicationId}`)
      .withInertia()
      .loginAs(owner)
    return (page.inertiaProps as TeamPage).interviews.interview
  }

  test('the candidate sees all of it, the team all but the times and only when it is over', async ({
    client,
    assert,
  }) => {
    fakeLlm()
    mail.fake()
    const { interview, candidate, application, owner } = await running()
    await answer(client, interview, candidate, { signals: { ...SENT, openSeconds: 1 } })

    const own = await candidatePage(client, interview, candidate)
    assert.isTrue(own.records)
    const seen = own.answered[0].signals!
    assert.containsSubset(seen, SENT)
    // The time is the server's own, whatever was sent.
    assert.closeTo(seen.openSeconds!, 60, 5)
    assert.sameMembers(Object.keys(seen), [...Object.keys(SENT), 'openSeconds'])

    const early = await teamPage(client, application.id, owner)
    assert.isNull(early.topics)
    assert.notInclude(JSON.stringify(early), 'pastedCharacters')

    await interview.refresh()
    await interview
      .merge({ status: 'finished', endReason: 'time', finishedAt: DateTime.now() })
      .save()
    const late = await teamPage(client, application.id, owner)
    assert.isTrue(late.records)
    // Exactly these: how long somebody took would tell who had more time.
    const { pastedCharacters, timesAway } = SENT
    assert.deepEqual(late.topics![0].exchanges[0].signals as object, {
      pastedCharacters,
      timesAway,
    })
    for (const time of ['openSeconds', 'firstTextSeconds']) {
      assert.notInclude(JSON.stringify(late), time)
    }

    // Nobody else's business.
    const { owner: stranger } = await createCompany()
    const other = await client.get(`/employer/applications/${application.id}`).loginAs(stranger)
    other.assertStatus(404)
  })

  test('missing or impossible signals never cost the answer', async ({ client, assert }) => {
    fakeLlm()
    const bad = [
      {},
      { signals: null },
      { signals: 'x'.repeat(10_000) },
      { signals: [1, 2, 3] },
      { signals: { firstTextSeconds: 1e12, pastedCharacters: ANSWER.length + 1, timesAway: -4 } },
      { signals: { firstTextSeconds: "'; DROP", pastedCharacters: {}, timesAway: [] } },
    ]
    for (const body of bad) {
      const { interview, candidate } = await running()
      const response = await answer(client, interview, candidate, body)
      assert.isUndefined(response.flashMessage('error'))
      const own = await candidatePage(client, interview, candidate)
      assert.equal(own.answered[0].answer, ANSWER)
      assert.deepInclude(own.answered[0].signals!, {
        firstTextSeconds: null,
        pastedCharacters: null,
        timesAway: null,
      })
    }
  })

  test('an answer stands when storing its signals fails', async ({ client, assert }) => {
    fakeLlm()
    const { interview, candidate } = await running()
    const fail = () => {
      throw new Error('no space left')
    }
    InterviewAnswerSignal.before('create', fail)
    try {
      const response = await answer(client, interview, candidate, { signals: SENT })
      response.assertStatus(302)
    } finally {
      InterviewAnswerSignal.$hooks.remove('before:create', fail)
    }
    const own = await candidatePage(client, interview, candidate)
    assert.equal(own.answered[0].answer, ANSWER)
    assert.notProperty(own.answered[0], 'signals')
  })

  test('nothing is recorded for whoever agreed to an earlier explanation: {$self}')
    .with([1, 2])
    .run(async ({ client, assert }, termsVersion) => {
      fakeLlm()
      const { interview, candidate, application, owner } = await running({ termsVersion })
      await answer(client, interview, candidate, { signals: SENT })
      assert.lengthOf(await messagesOf(interview), 2)
      assert.lengthOf(await InterviewAnswerSignal.all(), 0)

      const own = await candidatePage(client, interview, candidate)
      assert.isFalse(own.records)
      assert.notProperty(own.answered[0], 'signals')
      await interview.refresh()
      await interview
        .merge({ status: 'finished', endReason: 'time', finishedAt: DateTime.now() })
        .save()
      const team = await teamPage(client, application.id, owner)
      assert.isFalse(team.records)
      assert.notProperty(team.topics![0].exchanges[0], 'signals')
    })

  test('a second click or the time being up without a text records nothing more', async ({
    client,
    assert,
  }) => {
    fakeLlm()
    mail.fake()
    const twice = await running()
    await answer(client, twice.interview, twice.candidate, { signals: SENT })
    await answer(client, twice.interview, twice.candidate, { signals: { ...SENT, timesAway: 1 } })
    const rows = await InterviewAnswerSignal.all()
    assert.lengthOf(rows, 1)
    assert.equal(rows[0].timesAway, SENT.timesAway)

    const late = await running({
      questionOpenedAt: DateTime.now().minus({ minutes: 30, seconds: 10 }),
    })
    await answer(client, late.interview, late.candidate, { body: '', signals: SENT })
    await late.interview.refresh()
    assert.equal(late.interview.endReason, 'time')
    assert.lengthOf(await InterviewAnswerSignal.all(), 1)
  })

  test('no model gets them, neither for the next question nor for a score', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const { interview, candidate } = await running()
    const llm = fakeLlm()
      .answer('interview', { vague: false, followUp: '', next: 'And the second?' })
      .answer('scoring', {
        quotes: ['I built the booking service with two colleagues'],
        reason: 'It is there.',
        score: 4,
      })
    const signals = { firstTextSeconds: 47, pastedCharacters: 61, timesAway: 823 }
    await answer(client, interview, candidate, { signals })
    await client.post(`/interviews/${interview.id}/next`).withCsrfToken().loginAs(candidate)
    await interview.refresh()
    await interview
      .merge({
        status: 'finished',
        endReason: 'time',
        finishedAt: DateTime.now(),
        questionOpenedAt: null,
      })
      .save()
    assert.equal(await scoreFinishedInterviews(), 1)

    assert.isAtLeast(llm.calls.length, 2)
    for (const call of llm.calls) {
      const all = JSON.stringify(call)
      assert.include(all, 'booking service')
      assert.notMatch(all, /pasted|background|823|firstText|timesAway/)
    }
    const transcript = await interviewTranscript(interview.id)
    assert.sameMembers(Object.keys(transcript!.exchanges[0]), [
      'topic',
      'followUp',
      'question',
      'answer',
    ])
    const [card] = await db.from('interview_scorecards').where('interview_id', interview.id)
    assert.notMatch(JSON.stringify(card), /pasted|823/)
  })

  test('the list of applicants and its export know nothing of them', async ({ client, assert }) => {
    fakeLlm()
    const { interview, candidate, job, owner } = await running()
    await answer(client, interview, candidate, { signals: SENT })
    for (const path of ['applicants', 'applicants.csv']) {
      const response = await client.get(`/employer/jobs/${job.id}/${path}`).loginAs(owner)
      response.assertStatus(200)
      assert.include(response.text(), 'Ana Pop')
      assert.notMatch(response.text(), /pasted|timesAway|times_away/i)
    }
  })

  test('they go with the account', async ({ client, assert }) => {
    fakeLlm()
    const { interview, candidate } = await running()
    const other = await running()
    await answer(client, interview, candidate, { signals: SENT })
    await answer(client, other.interview, other.candidate, { signals: SENT })
    assert.lengthOf(await InterviewAnswerSignal.all(), 2)

    await deleteAccount(candidate)
    const [left, ...more] = await InterviewAnswerSignal.all()
    assert.lengthOf(more, 0)
    const messages = await messagesOf(other.interview)
    assert.equal(left.messageId, messages[1].id)
  })
})
