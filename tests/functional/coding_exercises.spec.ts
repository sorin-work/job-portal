import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import AuditLog from '#models/audit_log'
import CodingAttempt from '#models/coding_attempt'
import CodingExercise from '#models/coding_exercise'
import CodingRun from '#models/coding_run'
import Job from '#models/job'
import User from '#models/user'
import ExerciseInvitationNotification from '#mails/exercise_invitation_notification'
import ExerciseUpdateNotification from '#mails/exercise_update_notification'
import { swapCodeRunner } from '#services/code_runner/registry'
import { RunnerUnavailable, type CodeJob, type CodeRunner } from '#services/code_runner/runner'
import { checkHandIns, closeOverdueExercises } from '#services/exercise_service'
import { backgroundWorkDone } from '#services/identity/background'
import { CODE_MAX, EXERCISE_TERMS, MAX_RUNS, type Outcome } from '#domain/coding'
import { createApplication, createCompany, createJob, createUser } from '#tests/helpers'

/** "Programs" that print what `behave` says. Records what they were given. */
class TestRunner implements CodeRunner {
  readonly name = 'test'
  jobs: CodeJob[] = []
  down: 'no' | 'unreachable' | 'dies' = 'no'
  behave: (input: string, code: string) => Partial<Outcome> = (input) => ({ stdout: input })
  /** Awaited in the middle of a run. */
  meanwhile: () => Promise<unknown> = async () => {}

  async ready() {
    return this.down === 'no'
  }

  async run(job: CodeJob) {
    this.jobs.push(job)
    await this.meanwhile()
    if (this.down !== 'no') throw new RunnerUnavailable('SECRET detail', this.down === 'dies')
    return job.inputs.map((input) => ({
      status: 'ok' as const,
      stdout: '',
      stderr: '',
      ms: 1,
      ...this.behave(input, job.code),
    }))
  }
}

const HIDDEN = {
  name: 'HIDDEN-NAME',
  input: 'HIDDEN-INPUT',
  expected: 'HIDDEN-EXPECTED',
}

function createExercise(job: Job, overrides: Partial<CodingExercise> = {}) {
  return CodingExercise.create({
    jobId: job.id,
    enabled: true,
    text: 'TASK-TEXT: print the input.',
    languages: ['python', 'javascript'],
    starters: { python: '# start', javascript: '// start' },
    visibleTests: [
      { name: 'one', input: '1', expected: '1' },
      { name: null, input: '2', expected: 'two' },
    ],
    hiddenTests: [HIDDEN],
    minutes: 60,
    ...overrides,
  })
}

async function invited(overrides: Partial<CodingAttempt> = {}) {
  const { company, owner } = await createCompany()
  const job = await createJob(company)
  const exercise = await createExercise(job)
  const candidate = await createUser({ fullName: 'Ana Pop', password: 'candidate-password' })
  const application = await createApplication(job, candidate)
  const attempt = await CodingAttempt.create({
    applicationId: application.id,
    invitedById: owner.id,
    status: 'invited',
    expiresAt: DateTime.now().plus({ days: 14 }),
    ...overrides,
  })
  return { company, owner, job, exercise, candidate, application, attempt }
}

/** The same, started ten minutes ago. */
async function working(overrides: Partial<CodingAttempt> = {}) {
  const set = await invited()
  const at = DateTime.now().minus({ minutes: 10 })
  set.attempt.merge({
    status: 'active',
    exercise: set.exercise.copy(),
    consentedAt: at,
    startedAt: at,
    clockStartedAt: at,
    expiresAt: at.plus({ hours: 25 }),
    ...overrides,
  })
  await set.attempt.save()
  return set
}

const mine = { language: 'python', code: 'print(input())' }

function browser(client: ApiClient, user: User) {
  return {
    async props<Props = any>(url: string) {
      const response = await client.get(url).withInertia().loginAs(user)
      return response.inertiaProps as Props
    },
    async text(url: string) {
      const response = await client.get(url).loginAs(user)
      return response.text()
    },
    async status(url: string) {
      const response = await client.get(url).loginAs(user)
      return response.status()
    },
    post: (url: string, body: object = {}) =>
      client.post(url).json(body).withCsrfToken().loginAs(user).redirects(0),
    put: (url: string, body: object = {}) =>
      client.put(url).json(body).withCsrfToken().loginAs(user).redirects(0),
  }
}

type CandidateProps = {
  exercise: {
    status: string
    paused: boolean
    running: boolean
    block: string | null
    secondsLeft: number
    runsLeft: number
    hasHiddenTests: boolean
    task: { html: string; results: Array<{ status: string }> | null } | null
    written: { code: string } | null
  }
}

async function exerciseOf(me: ReturnType<typeof browser>, url: string) {
  const { exercise } = await me.props<CandidateProps>(url)
  return exercise
}

function setup(group: any) {
  const holder = { runner: new TestRunner() }
  group.each.setup(async () => {
    const rollBack = await testUtils.db().withGlobalTransaction()
    holder.runner = new TestRunner()
    const restore = swapCodeRunner(holder.runner)
    return async () => {
      await backgroundWorkDone()
      restore()
      mail.restore()
      await rollBack()
    }
  })
  return holder
}

test.group('Coding exercises: the candidate', (group) => {
  const at = setup(group)

  test('from the consent to the results and the email to the team', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { attempt, candidate, owner, application } = await invited()
    const url = `/exercises/${attempt.id}`
    const me = browser(client, candidate)

    const before = await me.text(url)
    assert.include(before, 'candidate/exercise')
    assert.notInclude(before, 'TASK-TEXT')

    await me.post(`${url}/start`, { consent: false, terms: EXERCISE_TERMS })
    await attempt.refresh()
    assert.equal(attempt.status, 'invited')

    await me.post(`${url}/start`, { consent: true, terms: EXERCISE_TERMS })
    await attempt.refresh()
    assert.equal(attempt.status, 'active')
    assert.isNotNull(attempt.clockStartedAt)
    assert.equal(attempt.termsVersion, EXERCISE_TERMS)
    assert.lengthOf(attempt.exercise!.hiddenTests, 1)

    const ran = await me.post(`${url}/run`, mine)
    ran.assertStatus(200)
    assert.deepEqual(ran.body(), { ok: true })
    assert.deepEqual(at.runner.jobs[0].inputs, ['1', '2'])
    const { exercise } = await me.props<CandidateProps>(url)
    assert.deepEqual(
      exercise.task!.results!.map((result) => result.status),
      ['passed', 'wrong']
    )
    assert.equal(exercise.runsLeft, MAX_RUNS - 1)

    await me.post(`${url}/hand-in`, { ...mine, code: 'print("last")' })
    await backgroundWorkDone()
    await attempt.refresh()
    assert.equal(attempt.status, 'finished')
    assert.equal(attempt.endReason, 'handed_in')
    assert.equal(attempt.code, 'print("last")')

    const final = await CodingRun.query().where('kind', 'final').firstOrFail()
    assert.equal(final.status, 'done')
    assert.equal(final.code, 'print("last")')
    assert.deepEqual(at.runner.jobs[1].inputs, ['1', '2', HIDDEN.input])
    // Whoever runs the code never learns what it should print.
    assert.notInclude(JSON.stringify(at.runner.jobs), HIDDEN.expected)
    assert.equal(final.hiddenResults![0].status, 'wrong')
    // A result is a fact and moves nobody.
    await application.refresh()
    assert.equal(application.status, 'new')

    mails.assertQueuedCount(ExerciseUpdateNotification, 1)
    mails.assertQueued(
      ExerciseUpdateNotification,
      (sent) => sent.event === 'finished' && sent.message.hasTo(owner.email)
    )
  })

  test('hidden tests never reach the candidate, whatever the code does', async ({
    client,
    assert,
  }) => {
    mail.fake()
    // A program that puts all it knows into every output it has.
    at.runner.behave = (input) => ({
      status: 'error',
      stdout: `seen ${input}`,
      stderr: `Error at ${input}`,
    })
    const { attempt, candidate, application } = await working()
    const url = `/exercises/${attempt.id}`
    const me = browser(client, candidate)
    const seen: string[] = []
    const look = async () => {
      for (const path of [url, `/applications/${application.id}`, '/applications']) {
        seen.push(await me.text(path), JSON.stringify(await me.props(path)))
      }
    }

    const act = async (action: string) => {
      const response = await me.post(`${url}/${action}`, mine)
      seen.push(response.text())
    }

    await look()
    await act('run')
    await look()
    await act('save')
    await act('hand-in')
    await backgroundWorkDone()
    await look()

    const final = await CodingRun.query().where('kind', 'final').firstOrFail()
    assert.include(final.hiddenResults![0].output, HIDDEN.input)
    assert.isTrue(seen.some((text) => text.includes('Error at 1')))
    for (const text of seen) assert.notMatch(text, /HIDDEN/)
  })

  test('strangers find nothing', async ({ client, assert }) => {
    const { attempt } = await working()
    const other = browser(client, await createUser())
    const { owner } = await createCompany()
    const employer = browser(client, owner)
    const url = `/exercises/${attempt.id}`
    assert.equal(await other.status(url), 404)
    for (const action of ['start', 'run', 'save', 'resume', 'hand-in', 'decline']) {
      const response = await other.post(`${url}/${action}`, { ...mine, consent: true })
      response.assertStatus(404)
      const refused = await employer.post(`${url}/${action}`, mine)
      assert.notEqual(refused.status(), 200)
    }
    assert.lengthOf(at.runner.jobs, 0)
    await attempt.refresh()
    assert.equal(attempt.status, 'active')
    assert.isNull(attempt.code)
  })

  test('a runner that is down costs neither time nor code nor a run', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const { attempt, candidate } = await working()
    const url = `/exercises/${attempt.id}`
    const me = browser(client, candidate)
    const page = async () => await exerciseOf(me, url)

    at.runner.down = 'unreachable'
    const failed = await me.post(`${url}/run`, mine)
    failed.assertStatus(503)
    assert.include(failed.body().error, 'your clock is stopped')
    assert.notInclude(failed.text(), 'SECRET')
    await attempt.refresh()
    assert.isNull(attempt.clockStartedAt)
    assert.equal(attempt.runsUsed, 0)
    assert.equal(attempt.code, mine.code)
    assert.closeTo(attempt.secondsUsed, 600, 3)

    // Nobody gets to think about the task meanwhile.
    const paused = await page()
    assert.isTrue(paused.paused)
    assert.isNull(paused.task)
    assert.isNull(paused.written)
    assert.closeTo(paused.secondsLeft, 3000, 3)
    const kept = await me.post(`${url}/save`, { ...mine, code: 'later' })
    assert.deepEqual(kept.body(), { saved: false })
    const again = await me.post(`${url}/run`, mine)
    again.assertStatus(409)

    await me.post(`${url}/resume`)
    await attempt.refresh()
    assert.isNull(attempt.clockStartedAt)
    await me.post(`${url}/resume`, { without: true })
    await attempt.refresh()
    assert.isNotNull(attempt.clockStartedAt)

    // Handing in works without a runner, and the tests follow when it is back.
    await me.post(`${url}/hand-in`, mine)
    await backgroundWorkDone()
    const final = await CodingRun.query().where('kind', 'final').firstOrFail()
    assert.equal(final.status, 'waiting')
    assert.equal(final.tries, 0)
    assert.equal(await checkHandIns(), 0)
    at.runner.down = 'no'
    assert.equal(await checkHandIns(), 1)
    await final.refresh()
    assert.equal(final.status, 'done')
    assert.equal(await checkHandIns(), 0)
  })

  test('nobody starts while the runner is down', async ({ client, assert }) => {
    at.runner.down = 'unreachable'
    const { attempt, candidate } = await invited()
    await browser(client, candidate).post(`/exercises/${attempt.id}/start`, {
      consent: true,
      terms: EXERCISE_TERMS,
    })
    await attempt.refresh()
    assert.equal(attempt.status, 'invited')
  })

  test('the clock stands still during a run, and only one runs at a time', async ({
    client,
    assert,
  }) => {
    const { attempt, candidate } = await working()
    const url = `/exercises/${attempt.id}`
    const me = browser(client, candidate)
    let during: CandidateProps['exercise'] | null = null
    let second = 0
    at.runner.meanwhile = async () => {
      at.runner.meanwhile = async () => {}
      during = await exerciseOf(me, url)
      const response = await me.post(`${url}/run`, mine)
      second = response.status()
    }
    const ran = await me.post(`${url}/run`, mine)
    ran.assertStatus(200)
    assert.isTrue(during!.running)
    assert.isFalse(during!.paused)
    assert.isNotNull(during!.task)
    assert.equal(second, 409)
    assert.lengthOf(at.runner.jobs, 1)
    await attempt.refresh()
    assert.isNotNull(attempt.clockStartedAt)
    assert.closeTo(attempt.secondsUsed, 600, 3)
  })

  test('a run whose process died stops the clock instead of the candidate', async ({
    client,
    assert,
  }) => {
    const { attempt, candidate } = await working({ clockStartedAt: null, secondsUsed: 60 })
    await CodingRun.create({
      attemptId: attempt.id,
      kind: 'run',
      status: 'running',
      language: 'python',
      code: 'x',
      startedAt: DateTime.now().minus({ minutes: 5 }),
    })
    const me = browser(client, candidate)
    const { exercise } = await me.props<CandidateProps>(`/exercises/${attempt.id}`)
    assert.isTrue(exercise.paused)
    await me.post(`/exercises/${attempt.id}/resume`)
    await attempt.refresh()
    assert.isNotNull(attempt.clockStartedAt)
  })

  test('when the time is up, the last saved code counts', async ({ client, assert }) => {
    mail.fake()
    const set = await working()
    const me = browser(client, set.candidate)
    const saved = await me.post(`/exercises/${set.attempt.id}/save`, mine)
    assert.deepEqual(saved.body(), { saved: true })
    await db
      .from('coding_attempts')
      .where('id', set.attempt.id)
      .update({ clock_started_at: DateTime.now().minus({ minutes: 70 }).toJSDate() })

    const late = await me.post(`/exercises/${set.attempt.id}/save`, { ...mine, code: 'too late' })
    assert.deepEqual(late.body(), { saved: false })
    await backgroundWorkDone()
    await set.attempt.refresh()
    assert.equal(set.attempt.endReason, 'time')
    assert.equal(set.attempt.code, mine.code)
    assert.equal(set.attempt.secondsUsed, 3600)
    assert.lengthOf(await CodingRun.query().where('kind', 'final').where('status', 'done'), 1)
  })

  test('what the page sends in the last minute still counts', async ({ client, assert }) => {
    mail.fake()
    const { attempt, candidate } = await working({
      clockStartedAt: DateTime.now().minus({ minutes: 60, seconds: 20 }),
    })
    const me = browser(client, candidate)
    const run = await me.post(`/exercises/${attempt.id}/run`, mine)
    run.assertStatus(409)
    await me.post(`/exercises/${attempt.id}/hand-in`, mine)
    await attempt.refresh()
    assert.equal(attempt.endReason, 'time')
    assert.equal(attempt.code, mine.code)
  })

  test('the scheduler closes what was left open, and once is enough', async ({ assert }) => {
    const { mails } = mail.fake()
    const late = await working({ clockStartedAt: DateTime.now().minus({ hours: 2 }) })
    const left = await working({
      clockStartedAt: null,
      expiresAt: DateTime.now().minus({ minutes: 1 }),
    })
    await working()
    assert.equal(await closeOverdueExercises(), 2)
    assert.equal(await closeOverdueExercises(), 0)
    await late.attempt.refresh()
    await left.attempt.refresh()
    assert.equal(late.attempt.endReason, 'time')
    assert.equal(left.attempt.endReason, 'abandoned')
    // Nothing was written, so there is nothing to test.
    assert.lengthOf(await CodingRun.all(), 0)
    mails.assertQueuedCount(ExerciseUpdateNotification, 2)
  })

  test('strange input is refused or cleaned, never an error', async ({ client, assert }) => {
    const { attempt, candidate } = await working()
    const url = `/exercises/${attempt.id}`
    const me = browser(client, candidate)
    for (const body of [
      { language: 'cobol', code: 'x' },
      { language: 'typescript', code: 'x' },
      { language: 'python', code: 'x'.repeat(CODE_MAX + 1) },
      { language: 'python', code: ['x'] },
      {},
    ]) {
      const response = await me.post(`${url}/run`, body)
      assert.include([409, 422], response.status())
    }
    assert.lengthOf(at.runner.jobs, 0)

    // PostgreSQL takes neither of these as they are.
    at.runner.behave = () => ({ stdout: 'a\u0000b\ud800<script>', stderr: '\u001b[31mred' })
    const odd = await me.post(`${url}/run`, { language: 'python', code: 'a\u0000b' })
    odd.assertStatus(200)
    const run = await CodingRun.query().where('status', 'done').firstOrFail()
    assert.equal(run.code, 'ab')
    assert.equal(run.visibleResults![0].output, 'ab\ufffd<script>')
    assert.equal(run.visibleResults![0].errors, 'red')
  })

  test('runs are limited, per account and in all', async ({ client, assert }) => {
    const { attempt, candidate } = await working({ runsUsed: MAX_RUNS })
    const url = `/exercises/${attempt.id}`
    const me = browser(client, candidate)
    const used = await me.post(`${url}/run`, mine)
    used.assertStatus(409)
    await attempt.merge({ runsUsed: 0 }).save()
    for (let i = 0; i < 29; i++) await me.post(`${url}/run`, {})
    const slowed = await me.post(`${url}/run`, mine)
    slowed.assertStatus(429)
    await attempt.refresh()
    // The clock is not touched by it, and handing in still works.
    assert.isNotNull(attempt.clockStartedAt)
    mail.fake()
    await me.post(`${url}/hand-in`, mine)
    await attempt.refresh()
    assert.equal(attempt.status, 'finished')
  })

  test('declining tells the team and moves nobody', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { attempt, candidate, application } = await working()
    const me = browser(client, candidate)
    await me.post(`/exercises/${attempt.id}/decline`)
    await me.post(`/exercises/${attempt.id}/decline`)
    await attempt.refresh()
    await application.refresh()
    assert.equal(attempt.status, 'declined')
    assert.equal(application.status, 'new')
    mails.assertQueuedCount(ExerciseUpdateNotification, 1)
    mails.assertQueued(ExerciseUpdateNotification, (sent) => sent.event === 'declined')
  })

  test('nothing goes on while the advert is hidden or after a rejection', async ({
    client,
    assert,
  }) => {
    const { attempt, candidate, job, application } = await working()
    const me = browser(client, candidate)
    const url = `/exercises/${attempt.id}`
    await job.merge({ hiddenAt: DateTime.now() }).save()
    const hold = await exerciseOf(me, url)
    assert.equal(hold.block, 'hold')
    assert.isNull(hold.task)
    const held = await me.post(`${url}/run`, mine)
    held.assertStatus(409)
    await job.merge({ hiddenAt: null }).save()
    await application.merge({ status: 'rejected' }).save()
    await me.post(`${url}/hand-in`, mine)
    await attempt.refresh()
    assert.equal(attempt.status, 'active')
    const closed = await exerciseOf(me, url)
    assert.equal(closed.block, 'closed')
  })

  test('deleting the account deletes the code and every run', async ({ client, assert }) => {
    const { attempt, candidate } = await working()
    const me = browser(client, candidate)
    await me.post(`/exercises/${attempt.id}/run`, mine)
    await me.post('/account/delete', { password: 'candidate-password' })
    assert.isNull(await User.find(candidate.id))
    assert.lengthOf(await CodingAttempt.all(), 0)
    assert.lengthOf(await CodingRun.all(), 0)
  })
})

test.group('Coding exercises: the employer', (group) => {
  const at = setup(group)

  const form = {
    enabled: true,
    text: 'Print the sum of all numbers in the input.',
    languages: ['python'],
    starters: { python: 'import sys', javascript: 'unused' },
    visibleTests: [{ name: ' Two ', input: '1\n2\n', expected: '3' }],
    hiddenTests: [{ name: '', input: '', expected: '' }],
    minutes: 45,
  }

  test('writes an exercise, tries it and sends it', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const application = await createApplication(job)
    const me = browser(client, owner)

    await me.post(`/employer/applications/${application.id}/exercise`)
    assert.lengthOf(await CodingAttempt.all(), 0)

    await me.put(`/employer/jobs/${job.id}/exercise`, form)
    const exercise = await CodingExercise.findByOrFail('jobId', job.id)
    assert.deepEqual(exercise.visibleTests, [{ name: 'Two', input: '1\n2\n', expected: '3' }])
    assert.deepEqual(exercise.hiddenTests, [{ name: null, input: '', expected: '' }])
    assert.deepEqual(exercise.starters, { python: 'import sys' })

    const tried = await me.post(`/employer/jobs/${job.id}/exercise/trial`, mine)
    tried.assertStatus(200)
    assert.equal(tried.body().visible[0].status, 'wrong')
    assert.equal(tried.body().hidden[0].status, 'passed')
    assert.lengthOf(await CodingRun.all(), 0)
    at.runner.down = 'unreachable'
    const down = await me.post(`/employer/jobs/${job.id}/exercise/trial`, mine)
    down.assertStatus(503)

    await me.post(`/employer/applications/${application.id}/exercise`)
    await me.post(`/employer/applications/${application.id}/exercise`)
    assert.lengthOf(await CodingAttempt.all(), 1)
    mails.assertQueuedCount(ExerciseInvitationNotification, 1)
    await application.refresh()
    assert.equal(application.status, 'new')
    const actions = await AuditLog.query().where('company_id', company.id).orderBy('id')
    assert.deepEqual(
      actions.map((row) => row.action),
      ['exercise.update', 'exercise.invite']
    )
  })

  test('mistakes in the form are named and change nothing', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const me = browser(client, owner)
    for (const patch of [
      { text: 'short' },
      { languages: [] },
      { languages: ['cobol'] },
      { visibleTests: [] },
      { visibleTests: Array.from({ length: 11 }, () => form.visibleTests[0]) },
      { hiddenTests: [{ input: 'x'.repeat(5000), expected: '' }] },
      { minutes: 5 },
    ]) {
      const response = await me.put(`/employer/jobs/${job.id}/exercise`, { ...form, ...patch })
      response.assertStatus(302)
    }
    assert.lengthOf(await CodingExercise.all(), 0)
  })

  test('another company finds nothing', async ({ client, assert }) => {
    const { job, application } = await working()
    const { owner } = await createCompany()
    const me = browser(client, owner)
    for (const path of [
      `/employer/jobs/${job.id}/exercise`,
      `/employer/jobs/${job.id}/exercise/trial`,
      `/employer/applications/${application.id}/exercise`,
    ]) {
      assert.equal(await me.status(path), 404)
      const posted = await me.post(path, mine)
      posted.assertStatus(404)
    }
    const put = await me.put(`/employer/jobs/${job.id}/exercise`, form)
    put.assertStatus(404)
    assert.lengthOf(at.runner.jobs, 0)
  })

  test('reads the code, all tests and the runs, but only when it is over', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const { attempt, candidate, application, owner } = await working()
    const me = browser(client, owner)
    const them = browser(client, candidate)
    const url = `/employer/applications/${application.id}/exercise`
    const report = async (query = '') => {
      const { exercise } = await me.props(url + query)
      return exercise.report
    }

    await them.post(`/exercises/${attempt.id}/run`, { ...mine, code: 'FIRST-TRY' })
    assert.isNull(await report())
    assert.notInclude(await me.text(`/employer/applications/${application.id}`), 'FIRST')

    await them.post(`/exercises/${attempt.id}/hand-in`, { ...mine, code: 'LAST-TRY' })
    await backgroundWorkDone()
    const over = await report()
    assert.equal(over.code, 'LAST-TRY')
    assert.equal(over.hiddenTests[0].expected, HIDDEN.expected)
    assert.equal(over.hiddenTests[0].result.status, 'wrong')
    assert.deepEqual(
      over.runs.map((run: any) => [run.kind, run.status, run.visible.passed]),
      [
        ['run', 'done', 1],
        ['final', 'done', 1],
      ]
    )
    assert.notInclude(JSON.stringify(over), 'FIRST-TRY')
    const opened = await report(`?run=${over.runs[0].id}`)
    assert.equal(opened.openRun.code, 'FIRST-TRY')

    // Not a run of this attempt, and not a number the database knows.
    const other = await working()
    const foreign = await CodingRun.create({
      attemptId: other.attempt.id,
      kind: 'run',
      status: 'done',
      language: 'python',
      code: 'FOREIGN',
    })
    for (const id of [foreign.id, 99999999999, 'x']) {
      const { openRun } = await report(`?run=${id}`)
      assert.isNull(openRun)
    }

    const { exercise: card } = await me.props(`/employer/applications/${application.id}`)
    assert.deepEqual(card.attempt.final.hidden, { passed: 0, total: 1 })
    assert.isFalse(card.offer.canInvite)
  })

  test('lets someone continue whose time ran out', async ({ client, assert }) => {
    mail.fake()
    const { attempt, candidate, application, owner } = await working({
      clockStartedAt: DateTime.now().minus({ hours: 2 }),
      language: 'python',
      code: 'half done',
    })
    await closeOverdueExercises()
    await backgroundWorkDone()
    await browser(client, owner).post(`/employer/applications/${application.id}/exercise`)
    await attempt.refresh()
    assert.equal(attempt.status, 'active')
    assert.equal(attempt.secondsUsed, 0)
    assert.isNull(attempt.clockStartedAt)

    const me = browser(client, candidate)
    await me.post(`/exercises/${attempt.id}/resume`)
    const { exercise } = await me.props<CandidateProps>(`/exercises/${attempt.id}`)
    assert.equal(exercise.written!.code, 'half done')
    await me.post(`/exercises/${attempt.id}/hand-in`, { ...mine, code: 'all done' })
    await backgroundWorkDone()
    const finals = await CodingRun.query().where('kind', 'final').orderBy('id')
    assert.deepEqual(
      finals.map((run) => run.code),
      ['half done', 'all done']
    )
  })

  test('code that breaks the runner is given up after five tries', async ({ client, assert }) => {
    mail.fake()
    const { attempt, candidate } = await working()
    at.runner.down = 'dies'
    await browser(client, candidate).post(`/exercises/${attempt.id}/hand-in`, mine)
    await backgroundWorkDone()
    for (let i = 0; i < 8; i++) await checkHandIns()
    const final = await CodingRun.query().where('kind', 'final').firstOrFail()
    assert.equal(final.status, 'failed')
    assert.lengthOf(at.runner.jobs, 5)
  })

  test('without a runner nothing is offered, and what is over can be read', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const restore = swapCodeRunner(null)
    try {
      const waiting = await invited()
      const me = browser(client, waiting.owner)
      const { application, job, attempt, candidate } = waiting
      const applicant = await createApplication(job)
      for (const path of [`/employer/jobs/${job.id}/edit`, `/employer/jobs/${job.id}/applicants`]) {
        const { exercisesAvailable } = await me.props(path)
        assert.isFalse(exercisesAvailable)
      }
      await me.post(`/employer/applications/${applicant.id}/exercise`)
      assert.lengthOf(await CodingAttempt.all(), 1)

      const them = browser(client, candidate)
      const own = await them.props(`/applications/${application.id}`)
      assert.isNull(own.exercise)
      await them.post(`/exercises/${attempt.id}/start`, { consent: true, terms: EXERCISE_TERMS })
      await attempt.refresh()
      assert.equal(attempt.status, 'invited')

      // Someone in the middle of it can still finish.
      const middle = await working()
      const they = browser(client, middle.candidate)
      const run = await they.post(`/exercises/${middle.attempt.id}/run`, mine)
      run.assertStatus(503)
      await they.post(`/exercises/${middle.attempt.id}/hand-in`, mine)
      await backgroundWorkDone()
      const { exercise } = await browser(client, middle.owner).props(
        `/employer/applications/${middle.application.id}/exercise`
      )
      assert.equal(exercise.report.code, mine.code)
    } finally {
      restore()
    }
  })

  test('a copy of an advert has the same exercise', async ({ client, assert }) => {
    const { job, owner } = await invited()
    await browser(client, owner).post(`/employer/jobs/${job.id}/duplicate`)
    const copy = await Job.query().whereNot('id', job.id).firstOrFail()
    const exercise = await CodingExercise.findByOrFail('jobId', copy.id)
    assert.equal(exercise.hiddenTests[0].name, HIDDEN.name)
  })
})
