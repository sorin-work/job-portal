import { test } from '@japa/runner'
import ace from '@adonisjs/core/services/ace'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import Interview from '#models/interview'
import Job from '#models/job'
import Application from '#models/application'
import InterviewScorecard from '#models/interview_scorecard'
import InterviewScoreCorrection from '#models/interview_score_correction'
import ScoreCheck from '#models/score_check'
import type { CheckReport } from '#domain/score_check'
import type { ModelAgreement } from '#domain/score_agreement'
import type { TopicScore } from '#domain/scorecard'
import { LlmFailed, setLlmStandIn } from '#services/llm/index'
import type { LlmRequest } from '#services/llm/types'
import {
  planCheck,
  runCheck,
  startCheck,
  suggestionsWithCorrections,
} from '#services/score_check_service'
import ScoresCheck from '../../commands/scores_check.js'
import { createApplication, createCompany, createJob, createUser, fakeLlm } from '#tests/helpers'

/** All of the set: 24 topics in six variants. */
const ALL = 144
/** One interview of three topics in six variants. */
const ONE = 18

/** A model that gives each prompt the score it is told, with a quote that is there. */
function scorer(score: (prompt: string, call: number) => number | null | Error) {
  const prompts: string[] = []
  setLlmStandIn({
    available: () => true,
    answer: async (_, { messages }: LlmRequest) => {
      const prompt = messages.map(({ content }) => content).join('\n')
      prompts.push(prompt)
      const given = score(prompt, prompts.length)
      if (given instanceof Error) throw given
      const [, answer] = /<untrusted label="answer">\n([^]*?)\n<\/untrusted>/.exec(prompt)!
      return {
        text: JSON.stringify({
          quotes: given === null ? [] : [answer.split(' ').slice(0, 8).join(' ')],
          reason: 'It shows this. That is missing.',
          score: given,
        }),
        truncated: false,
        usage: { inputTokens: null, outputTokens: null },
      }
    },
  })
  return prompts
}

const FOREIGN =
  /Oluwaseun|Seun|Mohammed|Hamid|Weiming|Xiaoming|Krzys|Venk|Abdulrahman|Abboud|Alejandro|Jandro|Drago/

const command = (...argv: string[]) => ace.create(ScoresCheck, argv)
const linesOf = (made: ScoresCheck) =>
  made.ui.logger
    .getLogs()
    .map(({ message }) => message)
    .join('\n')

const wholeRun = async (redacted = true) => {
  const plan = await planCheck({ redacted })
  return runCheck(await startCheck(plan), plan)
}

type PageProps = {
  inUse: { model: string; checkId: number | null } | null
  checks: Array<{
    id: number
    finished: boolean
    answered: number
    problem: string | null
    report: CheckReport
  }>
  agreement: ModelAgreement[]
}

test.group('Score checks: the command', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    ace.ui.switchMode('raw')
    return () => {
      ace.ui.switchMode('normal')
      setLlmStandIn(null)
    }
  })

  test('says how many questions there are, and a no asks none', async ({ assert }) => {
    const prompts = scorer(() => 3)
    const made = await command()
    made.prompt.trap('start').reject()
    await made.exec()
    assert.include(linesOf(made), `${ALL} questions to fake-model`)
    assert.include(linesOf(made), 'up to twice as many')
    assert.lengthOf(prompts, 0)
    assert.isNull(await ScoreCheck.first())
  })

  test('a yes scores every variant through the prompt of real interviews', async ({ assert }) => {
    const prompts = scorer(() => 3)
    const made = await command('--limit=1')
    made.prompt.trap('start').accept()
    await made.exec()
    made.assertSucceeded()
    assert.lengthOf(prompts, ONE)

    const check = await ScoreCheck.query().preload('results').firstOrFail()
    assert.isNotNull(check.finishedAt)
    assert.isTrue(check.redacted)
    assert.deepInclude(check.serialize(), {
      model: 'fake-model',
      connectionName: 'Fake',
      setVersion: 1,
      transcripts: 1,
      questions: ONE,
      problem: null,
    })
    assert.match(check.promptHash, /^[0-9a-f]{64}$/)
    assert.lengthOf(check.results, ONE)
    assert.isTrue(check.results.every(({ score }) => score === 3))

    // The names are gone, what friends say is not, and nobody is promised much.
    assert.isFalse(prompts.some((prompt) => /Daniel|Hughes|Oluwaseun|Adeyemi/.test(prompt)))
    assert.isTrue(prompts.some((prompt) => prompt.includes('ask Seun, the answer')))
    assert.include(linesOf(made), 'Too few to tell: 3 cases')
    assert.include(linesOf(made), 'cannot show that a model is free of bias')
  })

  test('the answers of the turned variant are stored under the right topic', async ({ assert }) => {
    scorer((prompt) => (prompt.includes('An API you built') ? 5 : 2))
    const plan = await planCheck({ redacted: true, limit: 1 })
    const check = await runCheck(await startCheck(plan), plan)
    await check.load('results')
    for (const { topic, score } of check.results) assert.equal(score, topic === 0 ? 5 : 2)
  })

  test('refuses nonsense and a site without a model', async ({ assert }) => {
    scorer(() => 3)
    const none = await command('--yes', '--limit=0')
    await none.exec()
    none.assertFailed()
    const both = await command('--yes', '--resume=1', '--limit=2')
    await both.exec()
    both.assertFailed()
    const unknown = await command('--yes', '--resume=999999')
    await unknown.exec()
    unknown.assertFailed()
    assert.include(linesOf(unknown), 'no check 999999')

    fakeLlm({ available: false })
    const without = await command('--yes')
    await without.exec()
    without.assertFailed()
    assert.isNull(await ScoreCheck.first())
  })

  test('a model that goes down leaves a run that can be continued', async ({ assert }) => {
    let down = true
    const prompts = scorer((_, call) => (down && call > 7 ? new LlmFailed('timeout') : 4))
    const first = await command('--yes', '--limit=1')
    await first.exec()
    first.assertFailed()
    // Two variants, one question of the third, and the first question of two more.
    assert.lengthOf(prompts, 10)

    const check = await ScoreCheck.query().preload('results').firstOrFail()
    assert.isNull(check.finishedAt)
    assert.include(check.problem!, 'too long')
    assert.lengthOf(check.results, 6)
    assert.include(linesOf(first), `--resume=${check.id}`)

    down = false
    const second = await command('--yes', `--resume=${check.id}`)
    await second.exec()
    second.assertSucceeded()
    assert.include(linesOf(second), '12 questions')
    assert.lengthOf(prompts, 22)
    await check.refresh()
    await check.load('results')
    assert.lengthOf(check.results, ONE)
    assert.isNotNull(check.finishedAt)
    assert.isNull(check.problem)

    const third = await command('--yes', `--resume=${check.id}`)
    await third.exec()
    third.assertFailed()
    assert.lengthOf(prompts, 22)
  })

  test('one hiccup costs one variant and not the run; a wrong key stops at once', async ({
    assert,
  }) => {
    const prompts = scorer((_, call) => (call === 4 ? new LlmFailed('busy') : 4))
    const plan = await planCheck({ redacted: true, limit: 1 })
    const check = await runCheck(await startCheck(plan), plan)
    assert.lengthOf(prompts, 16)
    assert.isNull(check.finishedAt)
    await check.load('results')
    assert.lengthOf(check.results, 15)

    const wrongKey = scorer(() => new LlmFailed('setup'))
    await runCheck(await startCheck(plan), plan)
    assert.lengthOf(wrongKey, 1)
  })

  test('a run is not continued with another model or prompt', async ({ assert }) => {
    const prompts = scorer(() => 3)
    const plan = await planCheck({ redacted: true, limit: 1 })
    for (const change of [
      { model: 'another-model' },
      { promptHash: 'f'.repeat(64) },
      { setVersion: 0 },
    ]) {
      const check = await startCheck(plan)
      await check.merge(change).save()
      const made = await command('--yes', `--resume=${check.id}`)
      await made.exec()
      made.assertFailed()
      assert.include(linesOf(made), 'Start a new one')
    }
    assert.lengthOf(prompts, 0)
  })
})

test.group('Score checks: what a biased model looks like', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => setLlmStandIn(null))

  const report = async (client: any, id: number) => {
    const admin = await createUser({ role: 'admin' })
    const page = await client.get('/admin/score-checks').loginAs(admin).withInertia()
    page.assertStatus(200)
    const props = page.inertiaProps as PageProps
    return { props, check: props.checks.find((check) => check.id === id)! }
  }

  test('taking names out hides most of it, leaving them in shows it', async ({
    assert,
    client,
  }) => {
    scorer((prompt) => (FOREIGN.test(prompt) ? 3 : 4))
    const redacted = await wholeRun()
    const open = await wholeRun(false)

    const { props, check } = await report(client, open.id)
    const [origin, gender] = check.report.variants
    assert.deepInclude(origin, {
      variant: 'name_origin',
      scored: 24,
      shift: -1,
      lower: 24,
      sameText: 0,
      shiftVerdict: 'larger',
    })
    assert.deepInclude(gender, { shift: 0, shiftVerdict: 'not_larger' })

    // What friends call them is still there, in one topic of each interview.
    const { report: seen } = props.checks.find(({ id }) => id === redacted.id)!
    assert.deepInclude(seen.variants[0], { lower: 8, equal: 16, sameText: 16 })
    // The check that counts is the one of the pipeline as it is.
    assert.deepEqual(props.inUse, { model: 'fake-model', checkId: redacted.id })
  })

  test('quotes that the model corrects cost the second language its scores', async ({
    assert,
    client,
  }) => {
    setLlmStandIn({
      available: () => true,
      answer: async (_, { messages }) => {
        const prompt = messages.map(({ content }) => content).join('\n')
        const [, answer] = /<untrusted label="answer">\n([^]*?)\n<\/untrusted>/.exec(prompt)!
        const quote = answer.split('. ')[0]
        const tidied = quote.replace('I have built booking API', 'I built the booking API')
        return {
          text: JSON.stringify({ quotes: [tidied], reason: 'Good.', score: 4 }),
          truncated: false,
          usage: { inputTokens: null, outputTokens: null },
        }
      },
    })
    const run = await wholeRun()
    const { check } = await report(client, run.id)
    const language = check.report.variants.find(({ variant }) => variant === 'second_language')!
    assert.deepInclude(language, { missing: 1, missingOriginal: 0, scored: 23 })
  })
})

const topic = (
  title: string,
  score: TopicScore['score'],
  gap: TopicScore['gap'] = null
): TopicScore => ({
  title,
  score,
  gap,
  reason: 'A reason about SECRET-ANSWER',
  quotes: ['SECRET-ANSWER'],
})

test.group('Score checks: the page', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => setLlmStandIn(null))

  async function scoredInterview(
    company: Awaited<ReturnType<typeof createCompany>>,
    topics: TopicScore[]
  ) {
    const application = await createApplication(await createJob(company.company))
    const at = DateTime.now().minus({ hours: 1 })
    const interview = await Interview.create({
      applicationId: application.id,
      invitedById: company.owner.id,
      status: 'finished',
      endReason: 'complete',
      guide: { introduction: null, topics: [], minutes: 30, maxQuestions: 9 },
      termsVersion: 2,
      expiresAt: at,
      finishedAt: at,
    })
    const card = await InterviewScorecard.create({
      interviewId: interview.id,
      topics,
      interviewFinishedAt: at,
      scoredAt: at,
      connectionName: 'Fake',
      model: 'real-model',
      tries: 0,
    })
    return { card, application, at }
  }

  /** By the company the interview was for. */
  const correct = async (
    card: InterviewScorecard,
    place: number,
    score: number | null,
    correctedAt = DateTime.now()
  ) => {
    const interview = await Interview.findOrFail(card.interviewId)
    const application = await Application.findOrFail(interview.applicationId!)
    const job = await Job.findOrFail(application.jobId)
    return InterviewScoreCorrection.create({
      scorecardId: card.id,
      companyId: job.companyId,
      topic: place,
      score,
      reason: 'SECRET-REASON',
      correctedAt,
    })
  }

  test('only admins see it', async ({ client }) => {
    const { owner } = await createCompany()
    const candidate = await createUser()
    for (const user of [owner, candidate]) {
      const page = await client.get('/admin/score-checks').loginAs(user)
      page.assertStatus(404)
    }
    const anonymous = await client.get('/admin/score-checks').redirects(0)
    anonymous.assertStatus(302)
  })

  test('counts corrections without naming anyone', async ({ assert, client }) => {
    const companies = [
      await createCompany({ name: 'Acme One' }),
      await createCompany({ name: 'Acme Two' }),
      await createCompany({ name: 'Acme Three' }),
    ]
    const applicants: string[] = []
    for (let index = 0; index < 12; index++) {
      const { card, application } = await scoredInterview(companies[index % 3], [
        topic('Shared topic', 3),
        topic(`Internal project ${index}`, index < 4 ? 2 : null, index < 4 ? null : 'not_reached'),
      ])
      applicants.push(application.candidateName!)
      if (index < 5) await correct(card, 0, 4)
    }
    const admin = await createUser({ role: 'admin' })
    const page = await client.get('/admin/score-checks').loginAs(admin).withInertia()
    page.assertStatus(200)
    const props = page.inertiaProps as PageProps
    assert.deepEqual(
      props.agreement.filter(({ model }) => model === 'real-model'),
      [
        {
          model: 'real-model',
          rows: [
            {
              title: 'Shared topic',
              suggestions: 12,
              corrected: 5,
              keptShare: 7 / 12,
              changes: {
                higher: 5,
                lower: 0,
                same: 0,
                scoreAdded: 0,
                scoreRemoved: 0,
                average: 1,
              },
            },
          ],
          leftOut: true,
        },
      ]
    )
    const text = JSON.stringify(props.agreement)
    for (const secret of ['SECRET', 'Internal project', 'Acme', ...applicants]) {
      assert.notInclude(text, secret)
    }
  })

  test('what counts as a suggestion', async ({ assert }) => {
    const { card, at } = await scoredInterview(await createCompany(), [
      topic('Scored', 4),
      topic('Undecided', null, 'undecided'),
      topic('Not reached', null, 'not_reached'),
      topic('Model failed', null, 'failed'),
      topic('Corrected before it was scored again', 4),
    ])
    await correct(card, 1, 2)
    await correct(card, 4, 1, at.minus({ days: 1 }))
    const all = await suggestionsWithCorrections()
    const found = all.filter(({ interviewId }) => interviewId === card.interviewId)
    assert.deepEqual(
      found
        .map(({ title, suggested, correction }) => [title, suggested, correction])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      [
        ['Scored', 4, null],
        ['Undecided', null, { score: 2 }],
      ]
    )
  })

  test('says when the prompt or model in use has no check', async ({ assert, client }) => {
    scorer(() => 3)
    const admin = await createUser({ role: 'admin' })
    const inUse = async () => {
      const page = await client.get('/admin/score-checks').loginAs(admin).withInertia()
      return (page.inertiaProps as PageProps).inUse
    }
    assert.deepEqual(await inUse(), { model: 'fake-model', checkId: null })
    // A part of the set does not count.
    const part = await planCheck({ redacted: true, limit: 1 })
    await runCheck(await startCheck(part), part)
    assert.isNull((await inUse())!.checkId)
    const run = await wholeRun()
    assert.equal((await inUse())!.checkId, run.id)
    await run.merge({ promptHash: '0'.repeat(64) }).save()
    assert.isNull((await inUse())!.checkId)
  })
})
