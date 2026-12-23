import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import InterviewJudgementNotification from '#mails/interview_judgement_notification'
import LookAgainNotification from '#mails/look_again_notification'
import type Application from '#models/application'
import AuditLog from '#models/audit_log'
import type Company from '#models/company'
import Interview from '#models/interview'
import InterviewMessage from '#models/interview_message'
import InterviewScorecard from '#models/interview_scorecard'
import LookAgainRequest from '#models/look_again_request'
import Notification from '#models/notification'
import type User from '#models/user'
import Webhook from '#models/webhook'
import { deleteAccount } from '#services/account_deletion'
import { findJudgement } from '#services/interview_judgement'
import { invite } from '#services/interview_service'
import { askToLookAgain, remindOfLookAgain } from '#services/look_again_service'
import { moveApplication } from '#services/pipeline_service'
import { ScoringRefused, correctScore, scoreNow } from '#services/scorecard_service'
import { ANSWER_WITHIN_DAYS, ASK_WITHIN_DAYS, REMIND_DAYS_BEFORE } from '#domain/look_again'
import { CHOSEN_EVENT_KEYS } from '#domain/public_api'
import { SCORE_MEANINGS } from '#domain/scorecard'
import InterviewGuide from '#models/interview_guide'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  drainJobs,
  fakeLlm,
  removeCommitted,
  scoreFinishedInterviews,
} from '#tests/helpers'

const REASON = 'I did answer the second question, please read it again.'
const ANSWER = 'We read your second answer again and you are right about it.'

const guide = {
  introduction: null,
  topics: [
    { title: 'Topic one', lookFor: 'HOPED for numbers' },
    { title: 'Topic two', lookFor: null },
  ],
  minutes: 30,
  maxQuestions: 9,
}

/** A finished interview with two topics and its scorecard, unless told otherwise. */
async function judged(options: { card?: boolean; endReason?: 'complete' | 'time' } = {}) {
  const { company, owner } = await createCompany({ name: 'Harbour Works' })
  const job = await createJob(company)
  await InterviewGuide.create({ jobId: job.id, enabled: true, inviteEveryone: false, ...guide })
  const candidate = await createUser({ fullName: 'Ana Pop' })
  const application = await createApplication(job, candidate, 'reviewing')
  const at = DateTime.now().minus({ hours: 2 })
  const interview = await Interview.create({
    applicationId: application.id,
    status: 'finished',
    endReason: options.endReason ?? 'complete',
    guide,
    termsVersion: 5,
    expiresAt: at,
    startedAt: at,
    finishedAt: at,
  })
  for (const [position, body] of ['Built what?', 'I built the booking service.'].entries()) {
    await InterviewMessage.create({
      interviewId: interview.id,
      topic: 0,
      followUp: false,
      position,
      role: position ? 'candidate' : 'interviewer',
      body,
    })
  }
  if (options.card !== false) {
    await InterviewScorecard.create({
      interviewId: interview.id,
      topics: [
        {
          title: 'Topic one',
          score: 4,
          gap: null,
          reason: 'MODELREASON it is a 4.',
          quotes: ['I built the booking service'],
        },
        { title: 'Topic two', score: null, gap: 'no_answer', reason: null, quotes: [] },
      ],
      interviewFinishedAt: at,
      scoredAt: at.plus({ minutes: 5 }),
      model: 'secret-model',
      tries: 0,
    })
  }
  return { company, owner, job, candidate, application, interview }
}

type Set = Awaited<ReturnType<typeof judged>>

const decide = ({ application, owner, company }: Set, to: Application['status']) =>
  moveApplication(application, to, owner, company)

const cardOf = (interview: Interview) =>
  InterviewScorecard.findByOrFail('interviewId', interview.id)

const requestOf = (interview: Interview) =>
  LookAgainRequest.findByOrFail('interviewId', interview.id)

test.group('Looking again', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  const calls = (client: any, { interview, application, candidate, owner }: Set) => {
    const post = (url: string, body: object, user: User) =>
      client.post(url).json(body).withCsrfToken().loginAs(user).redirects(0)
    const team = `/employer/applications/${application.id}`
    const read = (user = candidate) =>
      client.get(`/interviews/${interview.id}/judgement`).withInertia().loginAs(user)
    const teamPage = async (user = owner) => {
      const page = await client.get(team).withInertia().loginAs(user)
      return page.inertiaProps as any
    }
    return {
      read,
      /** What the candidate's page gets. */
      props: async () => {
        const page = await read()
        return page.inertiaProps as any
      },
      status: async () => {
        const page = await read()
        return page.status()
      },
      ask: (reason: unknown = REASON, user = candidate) =>
        post(`/interviews/${interview.id}/look-again`, { reason }, user),
      release: (user = owner) => post(`${team}/scorecard/release`, {}, user),
      answer: (body: object = {}, user = owner) =>
        post(`${team}/look-again`, { answer: ANSWER, changed: false, read: true, ...body }, user),
      team: teamPage,
      /** The part of the team's page that this is about. */
      lookAgain: async (user = owner) => {
        const props = await teamPage(user)
        return props.lookAgain
      },
      mine: async () => {
        const page = await client
          .get(`/applications/${application.id}`)
          .withInertia()
          .loginAs(candidate)
        return page.inertiaProps as any
      },
    }
  }

  test('before a release or a decision nothing tells whether there is a scorecard', async ({
    client,
    assert,
  }) => {
    const scored = await judged()
    const unscored = await judged({ card: false })
    const seen = []
    for (const set of [scored, unscored]) {
      const { read, ask, mine } = calls(client, set)
      const page = await read()
      page.assertStatus(404)
      // Not even that the reason is too short.
      const short = await ask('x')
      short.assertStatus(404)
      const asked = await ask()
      asked.assertStatus(404)
      const { judgement } = await mine()
      seen.push([page.text(), short.text(), asked.text(), judgement])
    }
    const strip = (answers: unknown[]) =>
      JSON.stringify(answers).replaceAll(/interviews\/\d+/g, 'interviews/n')
    assert.equal(strip(seen[0]), strip(seen[1]))
    assert.isNull(seen[0][3])
    assert.lengthOf(await LookAgainRequest.all(), 0)
    // The same as for an id that never existed, and for somebody else.
    const nowhere = await client
      .get('/interviews/99999999/judgement')
      .withInertia()
      .loginAs(scored.candidate)
    nowhere.assertStatus(404)
  })

  test('the page has words and quotes, and nothing the team keeps to itself', async ({
    client,
    assert,
  }) => {
    const set = await judged()
    const { application, owner, interview, candidate } = set
    await correctScore(application, 1, owner, { score: 2, reason: 'TEAMREASON' })
    await db.table('application_notes').insert({
      application_id: application.id,
      author_id: owner.id,
      body: 'TEAMNOTE',
      created_at: new Date(),
    })
    await decide(set, 'rejected')
    const { read, mine } = calls(client, set)
    const page = await read()
    page.assertStatus(200)
    assert.equal(page.header('cache-control'), 'private, no-store')
    const props = page.inertiaProps as any
    assert.deepEqual(props.topics, [
      {
        title: 'Topic one',
        words: SCORE_MEANINGS[4],
        note: null,
        person: null,
        quotes: ['I built the booking service'],
      },
      { title: 'Topic two', words: SCORE_MEANINGS[2], note: null, person: 'changed', quotes: [] },
    ])
    const html = await client.get(`/interviews/${interview.id}/judgement`).loginAs(candidate)
    for (const text of [JSON.stringify(props), html.text()]) {
      for (const secret of [
        'MODELREASON',
        'TEAMREASON',
        'TEAMNOTE',
        'HOPED',
        'secret-model',
        owner.fullName,
        owner.email,
        '"score"',
      ]) {
        assert.notInclude(text, secret)
      }
    }
    const { judgement } = await mine()
    assert.deepInclude(judgement, { interviewId: interview.id, asked: null })
    assert.isString(judgement.askUntil)
  })

  test('shown after {0}: {1}')
    .with([
      ['reviewing', 404],
      ['offer', 404],
      ['rejected', 200],
      ['hired', 200],
      ['withdrawn', 200],
    ] as Array<[Application['status'], number]>)
    .run(async ({ client }, [status, expected]) => {
      const set = await judged()
      await set.application.merge({ status }).save()
      const response = await calls(client, set).read()
      response.assertStatus(expected)
    })

  test('the company shows it once, with an email, and no model scores it again', async ({
    client,
    assert,
  }) => {
    fakeLlm()
    const { mails } = mail.fake()
    const set = await judged()
    const { application, interview, owner } = set
    const { release, read, team, ask } = calls(client, set)
    const before = await team()
    assert.deepInclude(before.lookAgain, { shown: null, canRelease: true })
    assert.isTrue(before.scorecard.canScore)
    await release()
    await release()
    mails.assertQueuedCount(1)
    mails.assertQueued(InterviewJudgementNotification, (sent) => sent.event === 'released')
    const page = await read()
    page.assertStatus(200)
    assert.isTrue((page.inertiaProps as any).application.open)
    const after = await team()
    assert.deepInclude(after.lookAgain, { canRelease: false })
    assert.deepInclude(after.lookAgain.shown, { because: 'released', by: owner.fullName })
    assert.isFalse(after.scorecard.canScore)
    const card = await cardOf(interview)
    await assert.rejects(() => scoreNow(application, card.scoredAt!.toISO()), ScoringRefused as any)
    assert.lengthOf(await AuditLog.query().where('action', 'interview.release'), 1)
    // They need not wait for the decision to ask.
    await ask()
    const { reason } = await requestOf(interview)
    assert.equal(reason, REASON)
  })

  test('there is nothing to show without a finished scorecard', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const none = await judged({ card: false })
    const missing = await calls(client, none).release()
    assert.isString(missing.flashMessage('error'))
    const set = await judged()
    const card = await cardOf(set.interview)
    await card
      .merge({ runToken: '3f0c5b1e-0000-4000-8000-000000000000', runAliveAt: DateTime.now() })
      .save()
    const running = await calls(client, set).release()
    assert.isString(running.flashMessage('error'))
    await card.refresh()
    assert.isNull(card.releasedAt)
    mails.assertNoneQueued()
  })

  test('a rejection that is taken back hides it again, unless they have asked', async ({
    client,
    assert,
  }) => {
    const quiet = await judged()
    await decide(quiet, 'rejected')
    assert.equal(await calls(client, quiet).status(), 200)
    await decide(quiet, 'reviewing')
    assert.equal(await calls(client, quiet).status(), 404)

    const asked = await judged()
    await decide(asked, 'rejected')
    await calls(client, asked).ask()
    await decide(asked, 'reviewing')
    assert.equal(await calls(client, asked).status(), 200)
  })

  test('one request per interview, also for the database', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const set = await judged()
    await decide(set, 'rejected')
    const { ask, props } = calls(client, set)
    for (const bad of [undefined, null, 'short', 'x'.repeat(2001), ['a']]) {
      const refused = await ask(bad ?? {})
      assert.isNotNull(refused.flashMessage('errors'))
    }
    assert.lengthOf(await LookAgainRequest.all(), 0)
    await ask()
    const again = await ask('Another reason that is long enough.')
    assert.include(again.flashMessage('error'), 'once per interview')
    const request = await requestOf(set.interview)
    assert.equal(request.reason, REASON)
    const days = request.dueAt.diff(request.askedAt, 'days').days
    assert.equal(days, ANSWER_WITHIN_DAYS)
    assert.lengthOf(
      mails.queued((queued) => queued instanceof LookAgainNotification),
      1
    )
    const seen = await props()
    assert.deepInclude(seen.request, { state: 'open', reason: REASON, answer: null })
    assert.isNull(seen.askUntil)
    // The decision stays.
    await set.application.refresh()
    assert.equal(set.application.status, 'rejected')
    const second = {
      interview_id: set.interview.id,
      reason: 'x',
      asked_at: new Date(),
      due_at: new Date(),
      about_scored_at: new Date(),
      scores_before: '[]',
      judged_by: '[]',
    }
    const error: any = await db
      .transaction((trx) => trx.table('look_again_requests').insert(second))
      .catch((problem) => problem)
    assert.equal(error.code, '23505')
  })

  test('not after the time to ask, and not after withdrawing', async ({ client, assert }) => {
    const late = await judged()
    await decide(late, 'rejected')
    await db
      .from('application_status_changes')
      .where('application_id', late.application.id)
      .update({
        created_at: DateTime.now().minus({ days: ASK_WITHIN_DAYS, minutes: 1 }).toJSDate(),
      })
    const withdrawn = await judged()
    await client
      .post(`/applications/${withdrawn.application.id}/withdraw`)
      .withCsrfToken()
      .loginAs(withdrawn.candidate)
      .redirects(0)
    for (const set of [late, withdrawn]) {
      const { ask, props } = calls(client, set)
      const { askUntil } = await props()
      assert.isNull(askUntil)
      const refused = await ask()
      assert.isString(refused.flashMessage('error'))
    }
    assert.lengthOf(await LookAgainRequest.all(), 0)
  })

  test('the answer comes from a person and says what the scores say', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const set = await judged()
    const { application, company, owner, interview } = set
    const judge = await addMember(company)
    await correctScore(application, 0, judge, { score: 3, reason: null })
    await decide(set, 'rejected')
    const { ask, answer, lookAgain, read } = calls(client, set)
    await ask()
    const forJudge = await lookAgain(judge)
    assert.deepInclude(forJudge.request, {
      state: 'open',
      youJudged: true,
      // Made the decision.
      judges: [owner.fullName],
    })

    for (const bad of [{ answer: 'ok' }, { read: false }, { changed: null }, { changed: 'x' }]) {
      const refused = await answer(bad)
      assert.isNotNull(refused.flashMessage('errors'))
    }
    const unchanged = await answer({ changed: true })
    assert.include(unchanged.flashMessage('error'), 'Correct the one')
    await correctScore(application, 1, judge, { score: 2, reason: null })
    const changed = await answer({ changed: false })
    assert.include(changed.flashMessage('error'), 'topic 2')
    const still = await requestOf(interview)
    assert.isNull(still.answeredAt)

    const fresh = await addMember(company)
    await answer({ changed: true }, fresh)
    const twice = await answer({ changed: true }, owner)
    assert.include(twice.flashMessage('error'), 'already')
    const request = await requestOf(interview)
    assert.deepInclude(request.$attributes, {
      answer: ANSWER,
      changed: true,
      answeredById: fresh.id,
      answeredByJudge: false,
    })
    assert.lengthOf(
      mails.queued(
        (queued) => queued instanceof InterviewJudgementNotification && queued.event === 'answered'
      ),
      1
    )

    const page = await read()
    const props = page.inertiaProps as any
    assert.deepInclude(props.request, { state: 'answered' })
    assert.deepInclude(props.request.answer, { text: ANSWER, changed: true, byJudge: false })
    for (const user of [fresh, judge, owner]) assert.notInclude(page.text(), user.fullName)
    const forTeam = await lookAgain()
    assert.equal(forTeam.request.answer.by, fresh.fullName)

    const [entry] = await AuditLog.query().where('action', 'interview.look_again')
    assert.deepEqual(entry.meta, { job: application.jobId, changed: true, late: false })
    await application.refresh()
    assert.equal(application.status, 'rejected')
  })

  test('nobody else gets near it', async ({ client, assert }) => {
    const set = await judged()
    await decide(set, 'rejected')
    const { ask, read, answer, release } = calls(client, set)
    const other = await createUser()
    const { owner: stranger } = await createCompany()
    for (const response of [
      await read(other),
      await ask(REASON, other),
      await release(stranger),
      await answer({}, stranger),
    ]) {
      response.assertStatus(404)
    }
    for (const response of [
      await read(set.owner),
      await release(set.candidate),
      await answer({}, set.candidate),
    ]) {
      response.assertStatus(403)
    }
    const nothing = await answer()
    assert.isString(nothing.flashMessage('error'))
    assert.lengthOf(await LookAgainRequest.all(), 0)
  })

  test('the company is reminded once before the day and once after it', async ({
    client,
    assert,
  }) => {
    const set = await judged()
    await decide(set, 'rejected')
    const { ask, props, answer } = calls(client, set)
    await ask()
    const { mails } = mail.fake()
    const due = (at: DateTime) =>
      LookAgainRequest.query()
        .where('interview_id', set.interview.id)
        .update({ due_at: at.toJSDate() })
    const events = () =>
      mails
        .queued((queued) => queued instanceof LookAgainNotification)
        .map((queued) => (queued as LookAgainNotification).event)

    assert.equal(await remindOfLookAgain(), 0)
    await due(DateTime.now().plus({ days: REMIND_DAYS_BEFORE, minutes: -1 }))
    assert.equal(await remindOfLookAgain(), 1)
    assert.equal(await remindOfLookAgain(), 0)
    await due(DateTime.now().minus({ minutes: 1 }))
    assert.equal(await remindOfLookAgain(), 1)
    assert.equal(await remindOfLookAgain(), 0)
    assert.deepEqual(events(), ['soon', 'late'])
    const late = await props()
    assert.equal(late.request.state, 'late')

    // Late is better than never.
    await answer()
    const answered = await props()
    assert.equal(answered.request.state, 'answered')
    const [entry] = await AuditLog.query().where('action', 'interview.look_again')
    assert.isTrue(entry.meta.late)
  })

  test('nobody is reminded of what is answered or withdrawn', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const answered = await judged()
    await decide(answered, 'rejected')
    await calls(client, answered).ask()
    await calls(client, answered).answer()
    const withdrawn = await judged()
    await calls(client, withdrawn).release()
    await calls(client, withdrawn).ask()
    await withdrawn.application.merge({ status: 'withdrawn' }).save()
    await LookAgainRequest.query().update({ due_at: new Date() })
    const before = mails.queued(() => true).length
    assert.equal(await remindOfLookAgain(), 0)
    assert.lengthOf(
      mails.queued(() => true),
      before
    )
    const refused = await calls(client, withdrawn).answer()
    assert.include(refused.flashMessage('error'), 'withdrawn')
    const seen = await calls(client, withdrawn).props()
    assert.equal(seen.request.state, 'ended')
  })

  test('an interview that goes on is judged again, and shown again only by a person', async ({
    client,
    assert,
  }) => {
    const set = await judged({ endReason: 'time' })
    const { application, interview, owner } = set
    const { release, ask, status, props } = calls(client, set)
    const llm = fakeLlm()
    await release()
    await invite(application, owner)
    // Nobody reads along, and there is no request yet.
    assert.equal(await status(), 404)
    await interview.refresh()
    await interview
      .merge({ status: 'finished', endReason: 'complete', finishedAt: DateTime.now() })
      .save()
    llm.answer('scoring', {
      quotes: ['I built the booking service'],
      reason: 'It shows. Something is missing.',
      score: 2,
    })
    assert.equal(await scoreFinishedInterviews(), 1)
    const card = await cardOf(interview)
    assert.isNull(card.releasedAt)
    assert.equal(await status(), 404)
    await release()
    await ask()
    const seen = await props()
    assert.equal(seen.topics[0].words, SCORE_MEANINGS[2])
  })

  test('goes with the account, and the colleague who answered only loses the name', async ({
    client,
    assert,
  }) => {
    const set = await judged()
    const colleague = await addMember(set.company)
    await decide(set, 'rejected')
    const { ask, answer, lookAgain } = calls(client, set)
    await ask()
    await answer({}, colleague)
    await deleteAccount(colleague)
    const kept = await lookAgain()
    assert.deepInclude(kept.request.answer, { text: ANSWER, by: 'Former member' })
    await deleteAccount(set.candidate)
    assert.lengthOf(await LookAgainRequest.all(), 0)
    const gone = await lookAgain()
    assert.isNull(gone)
    await drainJobs()
  })

  test('at the bell of the team until somebody opens the page, and gone with the account', async ({
    client,
    assert,
  }) => {
    const set = await judged()
    const colleague = await addMember(set.company)
    await decide(set, 'rejected')
    await calls(client, set).ask()
    await drainJobs()
    const items = (user: User) =>
      Notification.query().where({ user_id: user.id, mail: 'look_again' }).orderBy('id')
    const [item] = await items(set.owner)
    // A browser does not send what is after the #, and still it is this page.
    assert.equal(item.path, `/employer/applications/${set.application.id}#look-again`)
    const unread = async (path: string) => {
      const page = await client.get(path).loginAs(set.owner).withInertia()
      return (page.inertiaProps as any).unread
    }
    assert.equal(await unread('/employer'), 1)
    assert.equal(await unread(`/employer/applications/${set.application.id}`), 0)
    await item.refresh()
    assert.isNotNull(item.readAt)
    const [theirs] = await items(colleague)
    assert.isNull(theirs.readAt)

    await deleteAccount(set.candidate)
    assert.lengthOf([...(await items(set.owner)), ...(await items(colleague))], 0)
  })

  test('the list, the CSV and the webhooks know nothing of it', async ({ client, assert }) => {
    const set = await judged()
    await decide(set, 'rejected')
    const count = async () => {
      const rows = await db.from('webhook_deliveries')
      return rows.length
    }
    await Webhook.create({
      companyId: set.company.id,
      url: 'https://hr.example.com/hook',
      events: [...CHOSEN_EVENT_KEYS],
      secret: 'sealed',
    })
    const before = await count()
    await calls(client, set).ask()
    await calls(client, set).answer()
    assert.equal(await count(), before)
    for (const path of ['applicants', 'applicants.csv']) {
      const page = await client.get(`/employer/jobs/${set.job.id}/${path}`).loginAs(set.owner)
      page.assertStatus(200)
      assert.notInclude(page.text(), REASON)
      assert.notInclude(page.text(), 'lookAgain')
    }
  })
})

test.group('Looking again: at the same time', (group) => {
  // Without a transaction around the test, so that the requests really race.
  const companies: Company[] = []
  const users: User[] = []
  group.each.teardown(async () => {
    await db.from('background_jobs').delete()
    await removeCommitted(companies, users)
  })

  test('two clicks make one request and one email', async ({ assert }) => {
    const set = await judged()
    companies.push(set.company)
    users.push(set.candidate, set.owner)
    await decide(set, 'rejected')
    await db.from('background_jobs').delete()
    const judgement = (await findJudgement(set.candidate.id, set.interview.id))!
    const results = await Promise.allSettled([
      askToLookAgain(judgement, REASON),
      askToLookAgain(judgement, REASON),
      askToLookAgain(judgement, REASON),
    ])
    assert.lengthOf(
      results.filter(({ status }) => status === 'fulfilled'),
      1
    )
    assert.lengthOf(await db.from('background_jobs'), 1)
    const due = DateTime.now().plus({ days: 1 }).toJSDate()
    await LookAgainRequest.query().where('interview_id', set.interview.id).update({ due_at: due })
    const reminded = await Promise.all([remindOfLookAgain(), remindOfLookAgain()])
    assert.deepEqual(reminded.sort(), [0, 1])
  })
})
