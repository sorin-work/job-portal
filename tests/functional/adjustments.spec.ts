import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import AuditLog from '#models/audit_log'
import CodingAttempt from '#models/coding_attempt'
import CodingExercise from '#models/coding_exercise'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import type Job from '#models/job'
import SkillTestAttempt from '#models/skill_test_attempt'
import TimeChoice from '#models/time_choice'
import type User from '#models/user'
import InterviewUpdateNotification from '#mails/interview_update_notification'
import PersonAnswerNotification from '#mails/person_answer_notification'
import { API_SCOPE_KEYS } from '#domain/public_api'
import { EXERCISE_TERMS } from '#domain/coding'
import { INTERVIEW_TERMS } from '#domain/interview'
import { deleteAccount } from '#services/account_deletion'
import { swapCodeRunner } from '#services/code_runner/registry'
import type { CodeRunner } from '#services/code_runner/runner'
import { closeOverdueExercises, invite as sendExercise } from '#services/exercise_service'
import { backgroundWorkDone } from '#services/identity/background'
import { closeOverdueInterviews, invite } from '#services/interview_service'
import { remindOfPersonRequests } from '#services/person_requests'
import { issueToken } from '#services/public_api/tokens'
import { addQuestions, createTest } from '#services/skill_bank_service'
import { closeOverdueAttempts } from '#services/skill_test_service'
import { cancelTalk, offerTalk } from '#services/talk_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  fakeLlm,
  scoreFinishedInterviews,
} from '#tests/helpers'

const ANSWER = 'I built the booking service with two colleagues and ran it for three years.'
const mine = { language: 'python', code: 'print(input())' }

const runner: CodeRunner = {
  name: 'test',
  ready: async () => true,
  run: async ({ inputs }) =>
    inputs.map((input) => ({ status: 'ok' as const, stdout: input, stderr: '', ms: 1 })),
}

/** A company whose advert has an interview of 30 minutes and an exercise of 40. */
async function team() {
  const { company, owner } = await createCompany()
  const job = await createJob(company)
  await InterviewGuide.create({
    jobId: job.id,
    enabled: true,
    inviteEveryone: false,
    introduction: null,
    topics: ['One', 'Two', 'Three'].map((title) => ({ title, lookFor: null })),
    minutes: 30,
    maxQuestions: 9,
  })
  await CodingExercise.create({
    jobId: job.id,
    enabled: true,
    text: 'TASK-TEXT: print the input.',
    languages: ['python'],
    starters: {},
    visibleTests: [{ name: 'one', input: '1', expected: '1' }],
    hiddenTests: [],
    minutes: 40,
  })
  return { company, owner, job }
}

async function applicant(job: Job, owner: User) {
  const candidate = await createUser({ fullName: 'Ana Pop' })
  const application = await createApplication(job, candidate, 'reviewing')
  const { interview } = await invite(application, owner)
  const { attempt } = await sendExercise(application, owner)
  return { candidate, application, interview, attempt }
}

async function everything() {
  const from = await team()
  return { ...from, ...(await applicant(from.job, from.owner)) }
}

function browser(client: ApiClient, user: User) {
  return {
    async props(url: string): Promise<any> {
      const response = await client.get(url).withInertia().loginAs(user)
      response.assertStatus(200)
      return response.inertiaProps
    },
    post: (url: string, body: object = {}) =>
      client.post(url).json(body).withCsrfToken().loginAs(user).redirects(0),
    put: (url: string, body: object = {}) =>
      client.put(url).json(body).withCsrfToken().loginAs(user).redirects(0),
  }
}

const interviewStart = { consent: true, terms: INTERVIEW_TERMS }
const exerciseStart = { consent: true, terms: EXERCISE_TERMS }

function setup(group: any) {
  group.each.setup(async () => {
    const rollBack = await testUtils.db().withGlobalTransaction()
    const restore = swapCodeRunner(runner)
    const llm = fakeLlm()
    mail.fake()
    return async () => {
      llm.restore()
      await backgroundWorkDone()
      restore()
      mail.restore()
      await rollBack()
    }
  })
}

async function skillTest(minutes = 10) {
  const bank = await createTest({
    name: `Go ${minutes}`,
    enabled: true,
    questionCount: 5,
    minutes,
    passPercent: 60,
  })
  const option = (text: string, right: boolean) => ({ text, right })
  await addQuestions(
    bank.id,
    Array.from({ length: 10 }, (_, index) => ({
      prompt: `SECRET-QUESTION ${index}?`,
      options: [option('Yes', true), option('No', false)],
    }))
  )
  return bank
}

/** What somebody chose for every time. */
async function standing(userId: number) {
  const choice = await TimeChoice.findOrFail(userId)
  return choice.moreTime
}

/** Changes a row that the app may have written to meanwhile. */
async function change<Row extends Interview | CodingAttempt>(
  row: Row,
  changes: { questionOpenedAt?: DateTime; clockStartedAt?: DateTime; breakUntil?: DateTime }
) {
  await row.refresh()
  row.merge(changes)
  await row.save()
}

test.group('Adjustments: more time', (group) => {
  setup(group)

  test('{0}: the clock of an interview, of an exercise and of a test')
    .with([
      ['none', 30, 40, 10],
      ['half', 45, 60, 15],
      ['double', 60, 80, 20],
    ] as const)
    .run(async ({ client, assert }, [moreTime, interviewMinutes, exerciseMinutes, testMinutes]) => {
      fakeLlm().answer('interview', 'What did you build?')
      const { candidate, interview, attempt } = await everything()
      const me = browser(client, candidate)
      const chosen = { moreTime, always: false }

      await me.post(`/interviews/${interview.id}/start`, { ...interviewStart, ...chosen })
      await me.post(`/interviews/${interview.id}/next`)
      const shown = await me.props(`/interviews/${interview.id}`)
      assert.closeTo(shown.interview.secondsLeft, interviewMinutes * 60, 5)
      assert.isNull(shown.interview.timeChoice)

      await me.post(`/exercises/${attempt.id}/start`, { ...exerciseStart, ...chosen })
      const { exercise } = await me.props(`/exercises/${attempt.id}`)
      assert.closeTo(exercise.secondsLeft, exerciseMinutes * 60, 5)

      const bank = await skillTest()
      await me.post(`/skill-tests/${bank.id}/start`, chosen)
      const running = await me.props(`/skill-tests/${bank.id}`)
      assert.closeTo(running.attempt.secondsLeft, testMinutes * 60, 5)

      assert.isNull(await TimeChoice.find(candidate.id), 'once is not every time')
    })

  test('the time ends where it was granted to, and nothing remembers it afterwards', async ({
    client,
    assert,
  }) => {
    fakeLlm().answer('interview', 'What did you build?')
    const { candidate, interview, attempt } = await everything()
    const me = browser(client, candidate)
    const chosen = { moreTime: 'double' }
    const bank = await skillTest()
    await me.post(`/interviews/${interview.id}/start`, { ...interviewStart, ...chosen })
    await me.post(`/interviews/${interview.id}/next`)
    await me.post(`/exercises/${attempt.id}/start`, { ...exerciseStart, ...chosen })
    await me.post(`/skill-tests/${bank.id}/start`, chosen)
    const taken = await SkillTestAttempt.findByOrFail('userId', candidate.id)

    const rewind = async (minutes: [number, number, number]) => {
      const at = (ago: number) => DateTime.now().minus({ minutes: ago })
      await Interview.query()
        .where('id', interview.id)
        .update({ question_opened_at: at(minutes[0]).toJSDate() })
      await CodingAttempt.query()
        .where('id', attempt.id)
        .update({ clock_started_at: at(minutes[1]).toJSDate() })
      await SkillTestAttempt.query()
        .where('id', taken.id)
        .update({ ends_at: at(minutes[2] - 20).toJSDate() })
    }
    await rewind([59, 79, 19])
    assert.equal(await closeOverdueInterviews(), 0)
    assert.equal(await closeOverdueExercises(), 0)
    assert.equal(await closeOverdueAttempts(), 0)

    await rewind([62, 82, 22])
    assert.equal(await closeOverdueInterviews(), 1)
    assert.equal(await closeOverdueExercises(), 1)
    assert.equal(await closeOverdueAttempts(), 1)
    for (const row of [await interview.refresh(), await attempt.refresh()]) {
      assert.equal(row.endReason, 'time')
      assert.isNull(row.minutesAllowed)
    }
    assert.equal(interview.secondsUsed, 30 * 60)
    assert.equal(attempt.secondsUsed, 40 * 60)
    await taken.refresh()
    assert.equal(+taken.endsAt, +taken.finishedAt!)
  })

  test('for every time: chosen once, used everywhere, and taken back', async ({
    client,
    assert,
  }) => {
    const { job, owner, candidate, interview, attempt } = await everything()
    const me = browser(client, candidate)
    await me.post(`/interviews/${interview.id}/start`, {
      ...interviewStart,
      moreTime: 'half',
      always: true,
    })
    assert.equal(await standing(candidate.id), 'half')
    const { exercise } = await me.props(`/exercises/${attempt.id}`)
    assert.equal(exercise.timeChoice, 'half')
    const { timeChoice } = await me.props('/profile')
    assert.equal(timeChoice, 'half')

    // A page that says nothing, such as one from before an update.
    await me.post(`/exercises/${attempt.id}/start`, exerciseStart)
    await attempt.refresh()
    assert.equal(attempt.minutesAllowed, 60)

    const refused = await me.put('/profile/time', { moreTime: 'for ever' })
    refused.assertStatus(302)
    assert.equal(await standing(candidate.id), 'half')
    await me.put('/profile/time', { moreTime: 'double' })
    assert.equal(await standing(candidate.id), 'double')
    // One that is running keeps its time.
    await attempt.refresh()
    assert.equal(attempt.minutesAllowed, 60)
    await me.put('/profile/time', { moreTime: 'none' })
    assert.isNull(await TimeChoice.find(candidate.id))

    // At a start as well, by taking the tick away.
    await me.put('/profile/time', { moreTime: 'double' })
    const another = await createApplication(await createJob(await companyOf(job)), candidate)
    await InterviewGuide.create({
      jobId: another.jobId,
      enabled: true,
      inviteEveryone: false,
      introduction: null,
      topics: ['One', 'Two', 'Three'].map((title) => ({ title, lookFor: null })),
      minutes: 30,
      maxQuestions: 9,
    })
    const { interview: second } = await invite(another, owner)
    await me.post(`/interviews/${second.id}/start`, {
      ...interviewStart,
      moreTime: 'double',
      always: false,
    })
    await second.refresh()
    assert.equal(second.minutesAllowed, 60)
    assert.isNull(await TimeChoice.find(candidate.id))
  })

  test('a running clock does not move, whatever is sent later', async ({ client, assert }) => {
    const llm = fakeLlm().answer('interview', 'What did you build?')
    const { candidate, interview, attempt } = await everything()
    const me = browser(client, candidate)
    const more = { moreTime: 'double', always: true }
    await me.post(`/interviews/${interview.id}/start`, interviewStart)
    await me.post(`/interviews/${interview.id}/start`, { ...interviewStart, ...more })
    await me.post(`/interviews/${interview.id}/next`, more)
    await me.post(`/interviews/${interview.id}/next`, more)
    await interview.refresh()
    assert.equal(interview.minutesAllowed, 30)
    assert.lengthOf(llm.calls, 1)

    await me.post(`/exercises/${attempt.id}/start`, { ...exerciseStart, moreTime: 'none' })
    await me.post(`/exercises/${attempt.id}/resume`, more)
    await attempt.refresh()
    assert.equal(attempt.minutesAllowed, 40)

    const bank = await skillTest()
    await me.post(`/skill-tests/${bank.id}/start`, { moreTime: 'none' })
    const before = await SkillTestAttempt.findByOrFail('userId', candidate.id)
    await me.post(`/skill-tests/${bank.id}/start`, more)
    const [after, ...none] = await SkillTestAttempt.query().where('user_id', candidate.id)
    assert.lengthOf(none, 0)
    assert.equal(+after.endsAt, +before.endsAt)
  })

  test('whoever may continue chooses again, once', async ({ client, assert }) => {
    fakeLlm().answer('interview', 'What did you build?')
    const { application, owner, candidate, interview, attempt } = await everything()
    const me = browser(client, candidate)
    await me.post(`/interviews/${interview.id}/start`, interviewStart)
    await me.post(`/interviews/${interview.id}/next`)
    await me.post(`/exercises/${attempt.id}/start`, exerciseStart)
    const long = DateTime.now().minus({ hours: 5 })
    await change(interview, { questionOpenedAt: long })
    await change(attempt, { clockStartedAt: long })
    await invite(application, owner)
    await sendExercise(application, owner)

    const page = await me.props(`/interviews/${interview.id}`)
    assert.equal(page.interview.timeChoice, 'none')
    assert.isNull(page.interview.question, 'the question waits for them to be back')
    await me.post(`/interviews/${interview.id}/next`, { moreTime: 'double', always: false })
    await me.post(`/exercises/${attempt.id}/resume`, { moreTime: 'half', always: false })
    await interview.refresh()
    await attempt.refresh()
    assert.equal(interview.minutesAllowed, 60)
    assert.equal(attempt.minutesAllowed, 60)
    await me.post(`/interviews/${interview.id}/next`, { moreTime: 'none' })
    await interview.refresh()
    assert.equal(interview.minutesAllowed, 60)
  })
})

async function companyOf(job: Job) {
  await job.load('company')
  return job.company
}

test.group('Adjustments: breaks', (group) => {
  setup(group)

  test('an exercise is hidden and stands still, and takes nothing meanwhile', async ({
    client,
    assert,
  }) => {
    const { candidate, attempt } = await everything()
    const me = browser(client, candidate)
    const url = `/exercises/${attempt.id}`
    await me.post(`${url}/start`, exerciseStart)
    await change(attempt, { clockStartedAt: DateTime.now().minus({ minutes: 10 }) })

    await me.post(`${url}/break`, mine)
    const resting = await me.props(url)
    assert.isTrue(resting.exercise.onBreak)
    assert.isFalse(resting.exercise.paused)
    assert.notInclude(JSON.stringify(resting), 'TASK-TEXT')
    assert.isNull(resting.exercise.written)
    assert.closeTo(resting.exercise.secondsLeft, 30 * 60, 5)
    assert.closeTo(resting.exercise.breakSecondsLeft, 20 * 60, 5)

    const saved = await me.post(`${url}/save`, { ...mine, code: 'found it elsewhere' })
    assert.isFalse(saved.body().saved)
    const ran = await me.post(`${url}/run`, { ...mine, code: 'found it elsewhere' })
    ran.assertStatus(409)
    await attempt.refresh()
    assert.equal(attempt.code, mine.code)

    // Five minutes later.
    const until = DateTime.now().plus({ minutes: 15 })
    await attempt.merge({ breakUntil: until, clockStartedAt: until }).save()
    await me.post(`${url}/back`)
    const back = await me.props(url)
    assert.isNotNull(back.exercise.task)
    assert.closeTo(back.exercise.secondsLeft, 30 * 60, 5)
    assert.closeTo(back.exercise.breakSecondsLeft, 15 * 60, 5)
    // Being back twice gives nothing.
    await me.post(`${url}/back`)
    const twice = await me.props(url)
    assert.closeTo(twice.exercise.breakSecondsLeft, 15 * 60, 5)
  })

  test('a break ends by itself, and there are no more than the limit', async ({
    client,
    assert,
  }) => {
    const { candidate, attempt } = await everything()
    const me = browser(client, candidate)
    const url = `/exercises/${attempt.id}`
    await me.post(`${url}/start`, { ...exerciseStart, moreTime: 'double' })
    await me.post(`${url}/break`, mine)
    // It ended ten minutes ago, with the page closed.
    const ended = DateTime.now().minus({ minutes: 10 })
    await change(attempt, { breakUntil: ended, clockStartedAt: ended })
    const page = await me.props(url)
    assert.isFalse(page.exercise.onBreak)
    assert.closeTo(page.exercise.secondsLeft, 70 * 60, 5)
    assert.equal(page.exercise.breakSecondsLeft, 0)
    const refused = await me.post(`${url}/break`, mine)
    assert.include(refused.flashMessage('error'), 'used up')
    await attempt.refresh()
    assert.equal(+attempt.clockStartedAt!, +ended)
  })

  test('a test is hidden, its end moves, and no tick is taken', async ({ client, assert }) => {
    const candidate = await createUser()
    const me = browser(client, candidate)
    const bank = await skillTest()
    await me.post(`/skill-tests/${bank.id}/start`)
    const attempt = await SkillTestAttempt.findByOrFail('userId', candidate.id)
    const url = `/skill-tests/attempts/${attempt.id}`

    await me.post(`${url}/break`)
    await me.post(`${url}/break`)
    const page = await me.props(`/skill-tests/${bank.id}`)
    assert.isTrue(page.attempt.onBreak)
    assert.notInclude(JSON.stringify(page), 'SECRET-QUESTION')
    assert.closeTo(page.attempt.secondsLeft, 600, 5)
    assert.closeTo(page.attempt.breakSecondsLeft, 300, 5)
    for (const end of ['answers', 'finish']) {
      const refused = await me.post(`${url}/${end}`, { answers: [{ question: 0, choices: [0] }] })
      refused.assertStatus(422)
    }

    await me.post(`${url}/back`)
    const back = await me.props(`/skill-tests/${bank.id}`)
    assert.lengthOf(back.attempt.questions, 5)
    assert.closeTo(back.attempt.secondsLeft, 600, 5)
    assert.closeTo(back.attempt.breakSecondsLeft, 300, 5)

    // Used up while nobody was there: the test goes on and ends as any other.
    await me.post(`${url}/break`)
    await attempt.refresh()
    await attempt
      .merge({
        breakUntil: attempt.breakUntil!.minus({ minutes: 17 }),
        endsAt: attempt.endsAt.minus({ minutes: 17 }),
      })
      .save()
    assert.equal(await closeOverdueAttempts(), 1)
    await attempt.refresh()
    assert.isNull(attempt.breakUntil)
    assert.equal(attempt.breakSecondsUsed, 0)
  })

  test('nobody ends or takes a break for somebody else', async ({ client, assert }) => {
    const { candidate, owner, attempt } = await everything()
    const me = browser(client, candidate)
    await me.post(`/exercises/${attempt.id}/start`, exerciseStart)
    const bank = await skillTest()
    await me.post(`/skill-tests/${bank.id}/start`)
    const taken = await SkillTestAttempt.findByOrFail('userId', candidate.id)
    const other = browser(client, await createUser())
    for (const action of ['break', 'back']) {
      const exercise = await other.post(`/exercises/${attempt.id}/${action}`, mine)
      exercise.assertStatus(404)
      const skill = await other.post(`/skill-tests/attempts/${taken.id}/${action}`)
      skill.assertStatus(404)
      const employer = await browser(client, owner).post(`/exercises/${attempt.id}/${action}`, mine)
      employer.assertStatus(403)
    }
    await attempt.refresh()
    assert.isNull(attempt.breakUntil)
  })

  test('between two questions of an interview nothing is asked, counted or recorded', async ({
    client,
    assert,
  }) => {
    const llm = fakeLlm().answer('interview', 'What did you build?')
    const { candidate, interview } = await everything()
    const me = browser(client, candidate)
    const url = `/interviews/${interview.id}`
    await me.post(`${url}/start`, interviewStart)
    await me.post(`${url}/next`)
    await change(interview, { questionOpenedAt: DateTime.now().minus({ minutes: 2 }) })
    const signals = { firstTextSeconds: 5, pastedCharacters: 0, timesAway: 0 }
    await me.post(`${url}/answers`, { question: 0, body: ANSWER, signals })

    // The break: they come back hours later and look at the page.
    await interview.refresh()
    assert.isNull(interview.questionOpenedAt)
    const page = await me.props(url)
    assert.isNull(page.interview.question)
    assert.isFalse(page.interview.waiting)
    assert.closeTo(page.interview.secondsLeft, 28 * 60, 5)
    assert.lengthOf(llm.calls, 1)
    llm.answer('interview', { vague: false, followUp: '', next: 'What was hard?' })
    await me.post(`${url}/next`)
    const back = await me.props(url)
    assert.equal(back.interview.question.body, 'What was hard?')
    assert.closeTo(back.interview.secondsLeft, 28 * 60, 5)
    const [first, ...more] = back.interview.answered
    assert.lengthOf(more, 0)
    assert.deepEqual({ ...first.signals, openSeconds: null }, { ...signals, openSeconds: null })
    assert.closeTo(first.signals.openSeconds, 120, 5)
  })
})

test.group('Adjustments: what a company can tell', (group) => {
  setup(group)

  /**
   * The same interview and exercise, once within the usual time and once over
   * it. Answers all that the company and the models get of it.
   */
  async function taken(
    client: ApiClient,
    from: Awaited<ReturnType<typeof team>>,
    how: { moreTime: string; minutes: number; rest: boolean }
  ) {
    const llm = fakeLlm()
    const question = (next: string) => ({ vague: false, followUp: '', next })
    llm.answer('interview', 'First?', question('Second?'), question('Third?'), {
      vague: false,
      followUp: '',
    })
    const score = { score: 4, reason: 'Concrete.', quotes: [ANSWER] }
    llm.answer('scoring', score, score, score)
    const set = await applicant(from.job, from.owner)
    const me = browser(client, set.candidate)
    const chosen = { moreTime: how.moreTime, always: how.moreTime !== 'none' }
    const began = DateTime.now().minus({ hours: 3 })

    const url = `/interviews/${set.interview.id}`
    await me.post(`${url}/start`, { ...interviewStart, ...chosen })
    await set.interview.refresh()
    await set.interview.merge({ startedAt: began }).save()
    for (const position of [0, 2, 4]) {
      await me.post(`${url}/next`)
      await set.interview.refresh()
      await set.interview
        .merge({ questionOpenedAt: DateTime.now().minus({ minutes: how.minutes / 3 }) })
        .save()
      const signals = { firstTextSeconds: how.minutes, pastedCharacters: 0, timesAway: 0 }
      await me.post(`${url}/answers`, { question: position, body: ANSWER, signals })
    }
    await me.post(`${url}/next`)

    const task = `/exercises/${set.attempt.id}`
    await me.post(`${task}/start`, { ...exerciseStart, ...chosen })
    if (how.rest) {
      await me.post(`${task}/break`, mine)
      await me.post(`${task}/back`)
    }
    await set.attempt.refresh()
    await set.attempt
      .merge({ startedAt: began, clockStartedAt: DateTime.now().minus({ minutes: how.minutes }) })
      .save()
    await me.post(`${task}/run`, mine)
    await me.post(`${task}/hand-in`, mine)
    await backgroundWorkDone()
    await scoreFinishedInterviews()

    const boss = browser(client, from.owner)
    const { application } = set
    const applicantPage = await boss.props(`/employer/applications/${application.id}`)
    const report = await boss.props(`/employer/applications/${application.id}/exercise`)
    const { token } = await issueToken(from.company, from.owner, {
      name: 'HR',
      scopes: API_SCOPE_KEYS,
      expiresAt: null,
    })
    const api = await client
      .get(`/api/v1/applications/${application.id}`)
      .header('authorization', `Bearer ${token}`)
    api.assertStatus(200)
    const texts: Array<[string, number, string]> = []
    for (const path of [
      `/employer/jobs/${from.job.id}/applicants.csv`,
      `/employer/jobs/${from.job.id}/applicants`,
      '/employer/hiring',
      '/employer/hiring.csv',
      '/employer/usage',
      '/employer/activity',
    ]) {
      const response = await client.get(path).loginAs(from.owner)
      texts.push([path, response.status(), response.text()])
    }
    const audit = await AuditLog.query().where('company_id', from.company.id)
    texts.push(['audit', 200, JSON.stringify(audit.map((entry) => entry.serialize()))])
    texts.push(['api', 200, JSON.stringify(api.body())])
    texts.push(['page', 200, JSON.stringify({ applicantPage, report })])
    await set.interview.refresh()
    return { ...set, applicantPage, report, texts, began, calls: llm.calls }
  }

  test('the same page, prompts and files with twice the time as without', async ({
    client,
    assert,
  }) => {
    const from = await team()
    const usual = await taken(client, from, { moreTime: 'none', minutes: 24, rest: false })
    const longer = await taken(client, from, { moreTime: 'double', minutes: 54, rest: true })
    assert.equal(usual.interview.endReason, 'complete')
    assert.equal(longer.interview.endReason, 'complete')

    const comparable = ({ applicantPage, report }: typeof usual) => {
      const { interview, offer } = applicantPage.interviews
      const { runs, ...rest } = report.exercise.report
      return {
        offer,
        interview: { ...interview, invitedAt: null },
        exercise: { ...applicantPage.exercise.attempt, invitedAt: null },
        report: rest,
        runs: runs.map((run: any) => ({ ...run, id: null })),
      }
    }
    assert.deepEqual(comparable(longer), comparable(usual))
    // What the models were asked, for the questions and for the scores.
    assert.isAbove(usual.calls.length, 5)
    assert.deepEqual(
      longer.calls.map((call) => call.prompt),
      usual.calls.map((call) => call.prompt)
    )
    for (const { prompt } of longer.calls) assert.notMatch(prompt, /minute|seconds|\btime left/i)

    const start = longer.began.toUTC().toISO()!.slice(0, 16)
    for (const [path, status, text] of longer.texts) {
      assert.equal(status, 200, path)
      assert.notMatch(
        text,
        /minutes_?allowed|minutes_?used|more_?time|time_?choice|break_?until|break_?seconds|adjustment|openSeconds|firstTextSeconds/i,
        path
      )
      assert.notInclude(text, start, path)
    }
  })

  test('while it runs the company gets the day of the start and no end', async ({
    client,
    assert,
  }) => {
    const { application, owner, candidate, interview, attempt } = await everything()
    const me = browser(client, candidate)
    await me.post(`/interviews/${interview.id}/start`, { ...interviewStart, moreTime: 'double' })
    await me.post(`/exercises/${attempt.id}/start`, { ...exerciseStart, moreTime: 'double' })
    const page = await browser(client, owner).props(`/employer/applications/${application.id}`)
    for (const row of [page.interviews.interview, page.exercise.attempt]) {
      assert.equal(row.status, 'active')
      assert.isNull(row.expiresAt)
      assert.isNull(row.finishedOn)
      assert.match(row.startedOn, /^\d{4}-\d\d-\d\d$/)
    }
  })

  test('it goes with the account', async ({ client, assert }) => {
    const { candidate, interview, attempt } = await everything()
    const me = browser(client, candidate)
    await me.post(`/interviews/${interview.id}/start`, {
      ...interviewStart,
      moreTime: 'double',
      always: true,
    })
    await me.post(`/exercises/${attempt.id}/start`, exerciseStart)
    const bank = await skillTest()
    await me.post(`/skill-tests/${bank.id}/start`)
    assert.lengthOf(await TimeChoice.all(), 1)
    await deleteAccount(candidate)
    for (const table of ['time_choices', 'interviews', 'coding_attempts', 'skill_test_attempts']) {
      assert.lengthOf(await db.from(table), 0, table)
    }
  })
})

test.group('Adjustments: a person instead', (group) => {
  setup(group)

  const asked = async (client: ApiClient) => {
    const set = await everything()
    await browser(client, set.candidate).post(`/interviews/${set.interview.id}/person`)
    await set.interview.refresh()
    return set
  }
  const longAgo = (interview: Interview, days: number) =>
    interview
      .merge({
        personRequestedAt: interview.personRequestedAt!.minus({ days }),
        expiresAt: interview.expiresAt.minus({ days }),
      })
      .save()
  const offer = (applicationId: number, owner: User) =>
    offerTalk(applicationId, {
      placeKind: 'link',
      place: 'https://meet.example.com/a',
      message: null,
      people: [owner.id],
      times: [DateTime.now().plus({ days: 2 }).startOf('hour').toJSDate()],
      minutes: 30,
      zone: 'Europe/Berlin',
    })

  test('the company is told the wish and nothing about why', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { application, owner, interview } = await asked(client)
    const page = await browser(client, owner).props(`/employer/applications/${application.id}`)
    const { person } = page.interviews.interview
    assert.sameMembers(Object.keys(person), ['requestedOn', 'answer', 'open'])
    assert.isNull(person.answer)
    mails.assertQueued(InterviewUpdateNotification, (sent) => {
      sent.prepare()
      return sent.event === 'person' && !/adjust|disab|more time/i.test(sent.subject)
    })
    assert.equal(interview.status, 'person')
  })

  test('changing their mind, with the days of waiting given back', async ({ client, assert }) => {
    const { candidate, interview } = await asked(client)
    const me = browser(client, candidate)
    const before = interview.expiresAt
    // Longer than the invitation was good for.
    await longAgo(interview, 20)
    const page = await me.props(`/interviews/${interview.id}`)
    assert.deepEqual(page.interview.person, { answer: null, talkId: null, canTakeBack: true })
    await me.post(`/interviews/${interview.id}/take-back`)
    await interview.refresh()
    assert.equal(interview.status, 'invited')
    assert.closeTo(+interview.expiresAt, +before, 10_000)
    await me.post(`/interviews/${interview.id}/start`, interviewStart)
    await interview.refresh()
    assert.equal(interview.status, 'active')
  })

  test('no way back in the middle of a question or after an answer', async ({ client, assert }) => {
    fakeLlm().answer('interview', 'What did you build?')
    const { candidate, interview } = await everything()
    const me = browser(client, candidate)
    const url = `/interviews/${interview.id}`
    await me.post(`${url}/start`, interviewStart)
    await me.post(`${url}/next`)
    await me.post(`${url}/person`)
    await me.post(`${url}/take-back`)
    await interview.refresh()
    assert.equal(interview.status, 'person')

    const other = await asked(client)
    await browser(client, other.owner).post(
      `/employer/applications/${other.application.id}/person`,
      {
        answer: 'contacted',
      }
    )
    const own = browser(client, other.candidate)
    const refused = await own.post(`/interviews/${other.interview.id}/take-back`)
    assert.include(refused.flashMessage('error'), 'not possible any more')
    const page = await own.props(`/interviews/${other.interview.id}`)
    assert.equal(page.interview.person.answer, 'contacted')
    const stranger = await me.post(`/interviews/${other.interview.id}/take-back`)
    stranger.assertStatus(404)
  })

  test('times for a talk are the answer, until the company calls it off', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const { application, candidate, owner, interview } = await asked(client)
    const talk = await offer(application.id, owner)
    const me = browser(client, candidate)
    const page = await me.props(`/interviews/${interview.id}`)
    assert.deepEqual(page.interview.person, {
      answer: 'talk',
      talkId: talk.id,
      canTakeBack: true,
    })
    const mineToo = await me.props(`/applications/${application.id}`)
    assert.isTrue(mineToo.interview.answered)
    const teamPage = await browser(client, owner).props(`/employer/applications/${application.id}`)
    assert.equal(teamPage.interviews.interview.person.answer, 'talk')
    await longAgo(interview, 4)
    assert.equal(await remindOfPersonRequests(), 0)

    await cancelTalk(talk.id, 'team')
    const again = await me.props(`/interviews/${interview.id}`)
    assert.isNull(again.interview.person.answer)
    assert.equal(await remindOfPersonRequests(), 1)
    mails.assertQueued(
      InterviewUpdateNotification,
      ({ event }) => (event as string) === 'person_reminder'
    )
  })

  test('the interview after all, from the beginning or with a new clock', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    fakeLlm().answer('interview', 'What did you build?')
    const fresh = await asked(client)
    await longAgo(fresh.interview, 30)
    const answer = (set: typeof fresh, body: object) =>
      browser(client, set.owner).post(`/employer/applications/${set.application.id}/person`, body)
    await answer(fresh, { answer: 'interview' })
    await fresh.interview.refresh()
    assert.equal(fresh.interview.status, 'invited')
    assert.closeTo(fresh.interview.expiresAt.diffNow('days').days, 14, 0.1)
    mails.assertQueued(PersonAnswerNotification, (sent) => {
      sent.prepare()
      return sent.message.hasTo(fresh.candidate.email)
    })
    const again = await answer(fresh, { answer: 'interview' })
    assert.include(again.flashMessage('error'), 'waiting for an answer')
    mails.assertQueuedCount(PersonAnswerNotification, 1)
    const entries = await AuditLog.query().where('action', 'interview.person_answer')
    assert.lengthOf(entries, 1)

    const begun = await everything()
    const me = browser(client, begun.candidate)
    const url = `/interviews/${begun.interview.id}`
    await me.post(`${url}/start`, { ...interviewStart, moreTime: 'double' })
    await me.post(`${url}/next`)
    await me.post(`${url}/person`)
    await begun.interview.refresh()
    assert.isNull(begun.interview.minutesAllowed)
    await answer(begun, { answer: 'interview' })
    const page = await me.props(url)
    assert.equal(page.interview.status, 'active')
    assert.equal(page.interview.timeChoice, 'none')
    assert.closeTo(page.interview.secondsLeft, 30 * 60, 2)
    assert.equal(page.interview.person.answer, 'interview')
    // Asking once more is a new request.
    await me.post(`${url}/person`)
    const asksAgain = await me.props(url)
    assert.isNull(asksAgain.interview.person.answer)
  })

  test('refuses what cannot be answered, and strangers', async ({ client, assert }) => {
    const { company, application, interview, job } = await asked(client)
    const { owner: stranger } = await createCompany()
    const path = `/employer/applications/${application.id}/person`
    const foreign = await browser(client, stranger).post(path, { answer: 'contacted' })
    foreign.assertStatus(404)
    const colleague = browser(client, await addMember(company))
    const nonsense = await colleague.post(path, { answer: 'never' })
    nonsense.assertStatus(302)

    await InterviewGuide.query().where('job_id', job.id).update({ enabled: false })
    const off = await colleague.post(path, { answer: 'interview' })
    assert.include(off.flashMessage('error'), 'cannot be taken')
    await interview.refresh()
    assert.equal(interview.status, 'person')
    await application.merge({ status: 'rejected' }).save()
    const closed = await colleague.post(path, { answer: 'contacted' })
    assert.include(closed.flashMessage('error'), 'closed')
    await interview.refresh()
    assert.isNull(interview.personAnswer)
  })

  test('one reminder, after three days and only while it waits', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const waiting = await asked(client)
    const answered = await asked(client)
    const closed = await asked(client)
    const early = await asked(client)
    for (const { interview } of [waiting, answered, closed]) await longAgo(interview, 4)
    await longAgo(early.interview, 2)
    await browser(client, answered.owner).post(
      `/employer/applications/${answered.application.id}/person`,
      { answer: 'contacted' }
    )
    await closed.application.merge({ status: 'withdrawn' }).save()

    assert.equal(await remindOfPersonRequests(), 1)
    assert.equal(await remindOfPersonRequests(), 0)
    const isReminder = ({ event }: InterviewUpdateNotification) =>
      (event as string) === 'person_reminder'
    mails.assertQueued(
      InterviewUpdateNotification,
      (sent) => isReminder(sent) && sent.message.hasTo(waiting.owner.email)
    )
    // The queue looks again before it is sent.
    const queued = { applicationId: waiting.application.id, event: 'person_reminder' as const }
    assert.isNotNull(await InterviewUpdateNotification.fromQueue(queued))
    await browser(client, waiting.owner).post(
      `/employer/applications/${waiting.application.id}/person`,
      { answer: 'contacted' }
    )
    assert.isNull(await InterviewUpdateNotification.fromQueue(queued))
  })
})
