import { readdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { BaseMail } from '@adonisjs/mail'
import AuditLog from '#models/audit_log'
import BillingAccount from '#models/billing_account'
import plans from '#config/plans'
import CompanyInvitation from '#models/company_invitation'
import ContactRequest from '#models/contact_request'
import Interview from '#models/interview'
import InterviewScorecard from '#models/interview_scorecard'
import InterviewGuide from '#models/interview_guide'
import JobAlert from '#models/job_alert'
import Project from '#models/project'
import ProjectDocument from '#models/project_document'
import ProjectPerson from '#models/project_person'
import ProjectStep from '#models/project_step'
import LookAgainRequest from '#models/look_again_request'
import Offer from '#models/offer'
import UserToken from '#models/user_token'
import AdvertEndingNotification from '#mails/advert_ending_notification'
import ApplicationReceivedNotification from '#mails/application_received_notification'
import ApplicationStatusNotification from '#mails/application_status_notification'
import ApplicationWithdrawnNotification from '#mails/application_withdrawn_notification'
import BillingNotification from '#mails/billing_notification'
import CompanyInvitationNotification from '#mails/company_invitation_notification'
import CodingAttempt from '#models/coding_attempt'
import CodingExercise from '#models/coding_exercise'
import ExerciseInvitationNotification from '#mails/exercise_invitation_notification'
import ExerciseUpdateNotification from '#mails/exercise_update_notification'
import ContactAcceptedNotification from '#mails/contact_accepted_notification'
import ContactRequestNotification from '#mails/contact_request_notification'
import InterviewInvitationNotification from '#mails/interview_invitation_notification'
import InterviewJudgementNotification from '#mails/interview_judgement_notification'
import InterviewUpdateNotification from '#mails/interview_update_notification'
import JobAlertDigest from '#mails/job_alert_digest'
import Talk from '#models/talk'
import TalkSlot from '#models/talk_slot'
import TalkBookedNotification from '#mails/talk_booked_notification'
import TalkCancelledNotification from '#mails/talk_cancelled_notification'
import TalkInvitationNotification from '#mails/talk_invitation_notification'
import TalkReminderNotification from '#mails/talk_reminder_notification'
import TalkTimesWantedNotification from '#mails/talk_times_wanted_notification'
import { talkQuery, viewOf } from '#services/talk_facts'
import Engagement from '#models/engagement'
import Invoice from '#models/invoice'
import EngagementRate from '#models/engagement_rate'
import Timesheet from '#models/timesheet'
import EngagementUpdateNotification from '#mails/engagement_update_notification'
import InvoiceUpdateNotification from '#mails/invoice_update_notification'
import MoneyProblemNotification from '#mails/money_problem_notification'
import TimesheetDecisionNotification from '#mails/timesheet_decision_notification'
import TimesheetReminderNotification from '#mails/timesheet_reminder_notification'
import TimesheetsWaitingNotification from '#mails/timesheets_waiting_notification'
import VideoRequest from '#models/video_request'
import VideoAnswersSentNotification from '#mails/video_answers_sent_notification'
import VideoInvitationNotification from '#mails/video_invitation_notification'
import Webhook from '#models/webhook'
import WebhookOffNotification from '#mails/webhook_off_notification'
import LlmBudgetNotification from '#mails/llm_budget_notification'
import { budgetOf, setBudget } from '#services/llm/budget'
import LookAgainNotification from '#mails/look_again_notification'
import ModerationNotification from '#mails/moderation_notification'
import NewApplicationNotification from '#mails/new_application_notification'
import NotificationSummary from '#mails/notification_summary'
import Notification from '#models/notification'
import OfferAnswerNotification from '#mails/offer_answer_notification'
import OfferNotification from '#mails/offer_notification'
import PasswordResetNotification from '#mails/password_reset_notification'
import PersonAnswerNotification from '#mails/person_answer_notification'
import Referral from '#models/referral'
import ReferralConfirmNotification from '#mails/referral_confirm_notification'
import ProjectNewsNotification from '#mails/project_news_notification'
import ProjectOfferNotification from '#mails/project_offer_notification'
import ProjectTeamNotification from '#mails/project_team_notification'
import StartDocumentsNotification from '#mails/start_documents_notification'
import StartNewsNotification from '#mails/start_news_notification'
import StartReminderNotification from '#mails/start_reminder_notification'
import VerifyEmailNotification from '#mails/verify_email_notification'
import { CONTACT_LIMITS } from '#domain/contact_requests'
import { isAtBell } from '#domain/mail_kinds'
import { deleteAccount } from '#services/account_deletion'
import { sendDueAlerts } from '#services/alert_service'
import MockBilling from '#services/billing/mock'
import { swapBilling } from '#services/billing/registry'
import type { JobKind } from '#services/background/kinds'
import {
  defineJob,
  forgetOldJobs,
  isStuck,
  underway,
  type JobOptions,
} from '#services/background/queue'
import { Worker, workOff } from '#services/background/worker'
import { QueuedMail } from '#services/mail_queue'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  drainJobs,
} from '#tests/helpers'

const rows = () => db.from('background_jobs').orderBy('id')
const inMinutes = (minutes: number) => DateTime.now().plus({ minutes, seconds: 5 })

/** A kind that exists only in a test; pass it to the worker by hand. */
const probe = (options: Partial<JobOptions<{ n?: number }>> = {}, name = 'probe') =>
  defineJob<{ n?: number }>(name as JobKind, { retryAfter: [], run: async () => {}, ...options })

/** Catches what would go to the mail server; `fail` is thrown once each. */
function mailServer(...fail: Error[]) {
  const { transport } = mail.use()
  const send = transport.send
  const sent: Array<{ to: string; messageId: string; subject: string }> = []
  const tried: string[] = []
  transport.send = async (message: any) => {
    tried.push(message.messageId)
    const error = fail.shift()
    if (error) throw error
    sent.push({
      to: message.to[0].address ?? message.to[0],
      messageId: message.messageId,
      subject: message.subject,
    })
    return { messageId: message.messageId } as any
  }
  return { sent, tried, restore: () => (transport.send = send) }
}

const refused = () =>
  Object.assign(new Error('550 <someone@example.com> mailbox unavailable'), {
    code: 'EENVELOPE',
    responseCode: 550,
  })

test.group('Background jobs: the queue', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('what is done keeps no payload, and goes after a day', async ({ assert }) => {
    const seen: unknown[] = []
    const job = probe({ run: async (payload, { attempt }) => seen.push([payload, attempt]) })
    await job.add({ n: 1 })
    assert.lengthOf(await workOff(new Date(), [job]), 1)
    assert.deepEqual(seen, [[{ n: 1 }, 1]])
    const [row] = await rows()
    assert.deepInclude(row, { status: 'done', payload: null, attempts: 1, claim_token: null })

    await forgetOldJobs(DateTime.now().plus({ hours: 23 }))
    assert.lengthOf(await rows(), 1)
    await forgetOldJobs(DateTime.now().plus({ hours: 25 }))
    assert.lengthOf(await rows(), 0)
  })

  test('an error is retried later and later, then given up', async ({ assert }) => {
    let runs = 0
    const job = probe({
      retryAfter: [1, 5],
      run: async () => {
        runs += 1
        throw refused()
      },
    })
    await job.add({ n: 1 })
    const states = []
    for (const minutes of [0, 0, 1, 1, 5, 60]) {
      const [result] = await workOff(inMinutes(minutes).toJSDate(), [job])
      states.push(result?.state ?? null)
    }
    // Not before its time, and never after the last try.
    assert.deepEqual(states, ['retry', null, 'retry', null, 'failed', null])
    assert.equal(runs, 3)
    const [row] = await rows()
    assert.deepInclude(row, { status: 'failed', last_error: 'EENVELOPE 550', payload: { n: 1 } })
    await forgetOldJobs(DateTime.now().plus({ days: 13 }))
    assert.lengthOf(await rows(), 1)
    await forgetOldJobs(DateTime.now().plus({ days: 15 }))
    assert.lengthOf(await rows(), 0)
  })

  test('one unfinished job per key', async ({ assert }) => {
    const job = probe()
    assert.isTrue(await job.add({ n: 1 }, { key: 'one' }))
    assert.isFalse(await job.add({ n: 2 }, { key: 'one' }))
    assert.isTrue(await job.add({ n: 3 }, { key: 'two' }))
    assert.equal(await underway('one'), 'waiting')
    await workOff(new Date(), [job])
    assert.isNull(await underway('one'))
    assert.isTrue(await job.add({ n: 4 }, { key: 'one' }))
  })

  test('what somebody waits for goes first', async ({ assert }) => {
    const order: Array<number | undefined> = []
    const job = probe({ run: async ({ n }) => order.push(n) })
    await job.add({ n: 1 }, { priority: 'low' })
    await job.add({ n: 2 })
    await job.add({ n: 3 })
    await workOff(new Date(), [job])
    assert.deepEqual(order, [2, 3, 1])
  })

  test('a kind this version does not know stays where it is', async ({ assert }) => {
    await probe({}, 'from_a_newer_version').add({})
    assert.lengthOf(await drainJobs(), 0)
    const [row] = await rows()
    assert.equal(row.status, 'waiting')
  })

  test('a claim without a sign of life runs out, and the late one changes nothing', async ({
    assert,
  }) => {
    let runs = 0
    let wake = () => {}
    const asleep = new Promise<void>((resolve) => (wake = resolve))
    const job = probe({
      retryAfter: [1],
      run: async () => {
        runs += 1
        if (runs === 1) await asleep
        return runs
      },
    })
    await job.add({})
    const first = workOff(new Date(), [job])
    while (runs === 0) await sleep(5)
    assert.lengthOf(await workOff(inMinutes(1).toJSDate(), [job]), 0)

    const [second] = await workOff(inMinutes(2).toJSDate(), [job])
    assert.deepInclude(second, { state: 'done', result: 2 })
    wake()
    const [late] = await first
    assert.equal(late.state, 'lost')
    const [row] = await rows()
    assert.deepInclude(row, { status: 'done', attempts: 2 })
  })

  test('a job that takes its worker down every time is given up', async ({ assert }) => {
    const job = probe({ retryAfter: [1], run: async () => assert.fail('not again') })
    await job.add({})
    const long = DateTime.now().minus({ minutes: 5 }).toJSDate()
    await db.from('background_jobs').update({ status: 'running', attempts: 2, claimed_until: long })
    const [result] = await workOff(new Date(), [job])
    assert.equal(result.state, 'failed')
    const [row] = await rows()
    assert.equal(row.last_error, 'worker_stopped')
  })

  test('a queue nobody works on is noticed', async ({ assert }) => {
    const job = probe()
    await job.add({})
    assert.isFalse(await isStuck())
    assert.isTrue(await isStuck(DateTime.now().plus({ minutes: 11 })))
    await workOff(new Date(), [job])
    await job.add({})
    assert.isFalse(await isStuck())
  })
})

test.group('Background jobs: emails', (group) => {
  let server: ReturnType<typeof mailServer> | null = null
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => {
    server?.restore()
    server = null
    mail.restore()
  })

  test('registering queues the confirmation, and it goes out once', async ({ client, assert }) => {
    server = mailServer()
    await client
      .post('/register')
      .form({
        fullName: 'Ana Secretname',
        email: 'ana.secret@example.com',
        password: 'secret-password',
        passwordConfirmation: 'secret-password',
        accountType: 'candidate',
      })
      .withCsrfToken()
      .redirects(0)
    const [row] = await rows()
    assert.deepInclude(row, { kind: 'mail', status: 'waiting' })
    assert.deepEqual(row.payload, { mail: 'verify_email', data: { userId: row.user_id } })
    assert.lengthOf(server.sent, 0)

    await drainJobs()
    await drainJobs(inMinutes(60))
    assert.lengthOf(server.sent, 1)
    assert.equal(server.sent[0].to, 'ana.secret@example.com')
  })

  test('a mail server that is away: later again, as the same message', async ({ assert }) => {
    server = mailServer(refused(), refused())
    await mail.sendLater(new VerifyEmailNotification(await createUser({ verified: false })))
    await drainJobs()
    const [row] = await rows()
    assert.equal(row.status, 'waiting')
    assert.notInclude(row.last_error, '@')
    await drainJobs(inMinutes(1))
    await drainJobs(inMinutes(5))
    assert.lengthOf(server.sent, 1)
    assert.lengthOf(server.tried, 3)
    assert.match(server.tried[0], /^<job-\d+-\w+@.+>$/)
    assert.lengthOf([...new Set(server.tried)], 1)
  })

  test('an email whose record is gone ends quietly', async ({ assert }) => {
    server = mailServer()
    const { company, owner } = await createCompany()
    const application = await createApplication(await createJob(company))
    await application.load('job')
    const candidate = await createUser({ verified: false })
    const token = await UserToken.issue(candidate, 'password_reset', 60)
    await mail.sendLater(new ApplicationStatusNotification(application, company, 'rejected'))
    await mail.sendLater(
      new NewApplicationNotification([owner.email], application.job, application.id)
    )
    await mail.sendLater(new VerifyEmailNotification(candidate))
    await mail.sendLater(new PasswordResetNotification(candidate, token))
    // All that these find is an anonymous row, nothing, and a used link.
    await db
      .from('applications')
      .where('id', application.id)
      .update({ candidate_email: null, anonymised_at: new Date() })
    await UserToken.query().update({ used_at: new Date() })
    await candidate.merge({ emailVerifiedAt: DateTime.now() }).save()

    const results = await drainJobs()
    assert.lengthOf(results, 4)
    for (const result of results) assert.deepInclude(result, { state: 'done', result: 'dropped' })
    assert.lengthOf(server.sent, 0)
  })

  test('deleting an account deletes what waits for it', async ({ assert }) => {
    server = mailServer()
    const candidate = await createUser()
    const other = await createUser({ verified: false })
    const { company } = await createCompany()
    const application = await createApplication(await createJob(company), candidate)
    await application.load('job')
    const token = await UserToken.issue(candidate, 'password_reset', 60)
    await mail.sendLater(new PasswordResetNotification(candidate, token))
    await mail.sendLater(new ApplicationStatusNotification(application, company, 'offer'))
    await mail.sendLater(new VerifyEmailNotification(other))
    await deleteAccount(candidate)
    const left = await rows()
    assert.deepEqual(
      left.map((row) => row.user_id),
      [other.id]
    )
    await drainJobs()
    assert.deepEqual(
      server.sent.map(({ to }) => to),
      [other.email]
    )
  })

  test('a refused move sends nothing, a made one is kept with its email', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const application = await createApplication(await createJob(company))
    const move = (to: string) =>
      client
        .post(`/employer/applications/${application.id}/status`)
        .form({ status: to })
        .withCsrfToken()
        .loginAs(owner)
        .redirects(0)
    await move('rejected')
    await move('hired')
    const queued = await rows()
    assert.deepEqual(
      queued.map((row) => row.payload.data),
      [{ applicationId: application.id, status: 'rejected' }]
    )
  })

  test('every email in app/mails can be queued', async ({ assert }) => {
    // One that extends BaseMail directly still goes out, but from memory: a
    // restart loses it. docs/background-jobs.md says how to add one.
    for (const file of await readdir(app.makePath('app/mails'))) {
      const { default: Mail } = await import(app.makeURL('app/mails', file).href)
      assert.isTrue(Mail.prototype instanceof QueuedMail, `${file} extends QueuedMail`)
      assert.isFunction(Mail.fromQueue, `${file} has fromQueue()`)
    }
  })

  test('every email comes out of the queue as it went in, stored without personal data', async ({
    assert,
    cleanup,
  }) => {
    const { company, owner } = await createCompany({ name: "Secretfirm & O'Neill" })
    cleanup(swapBilling({ provider: new MockBilling({ secret: 'billing-secret' }), plans }))
    await BillingAccount.create({
      companyId: company.id,
      provider: 'mock',
      test: true,
      reference: randomUUID(),
      status: 'canceled',
      plan: plans.paid[0].key,
    })
    await addMember(company)
    const team = await db
      .from('users')
      .whereIn('id', db.from('company_members').where('company_id', company.id).select('user_id'))
      .orderBy('id')
    const everyone = team.map((user) => user.email as string)
    const candidate = await createUser({ fullName: 'Ana Secretname', verified: false })
    const job = await createJob(company, { title: 'Secret Developer' })
    await job.load('company')
    const application = await createApplication(job, candidate)
    await application.load('job')
    const guide = { introduction: null, topics: [], minutes: 30, maxQuestions: 9 }
    await InterviewGuide.create({ jobId: job.id, enabled: true, inviteEveryone: false, ...guide })
    const interview = await Interview.create({
      applicationId: application.id,
      status: 'invited',
      personAnswer: 'interview',
      personAnsweredAt: DateTime.now(),
      expiresAt: DateTime.now().plus({ days: 7 }),
    })
    const request = await ContactRequest.create({
      candidateId: candidate.id,
      companyId: company.id,
      jobId: job.id,
      kind: 'apply',
      message: 'Hello',
      status: 'pending',
      expiresAt: DateTime.now().plus({ days: 7 }),
    })
    const { token, tokenHash } = CompanyInvitation.newToken()
    const invitation = await CompanyInvitation.create({
      companyId: company.id,
      email: 'new.secret@example.com',
      role: 'recruiter',
      tokenHash,
      invitedById: owner.id,
      expiresAt: DateTime.now().plus({ days: 7 }),
    })
    const alert = await JobAlert.create({
      userId: candidate.id,
      name: 'Secret search',
      query: 'q=secret',
      frequency: 'daily',
    })
    const resetToken = await UserToken.issue(candidate, 'password_reset', 60)
    const names = { name: candidate.fullName, job: job.title, company: company.name }

    await CodingExercise.create({
      jobId: job.id,
      enabled: true,
      text: 'Add two numbers.',
      minutes: 45,
      languages: ['python'],
      starters: {},
      visibleTests: [],
      hiddenTests: [],
    })
    const attempt = await CodingAttempt.create({
      applicationId: application.id,
      status: 'invited',
      expiresAt: DateTime.now().plus({ days: 7 }),
    })

    const video = await VideoRequest.create({
      applicationId: application.id,
      invitedById: owner.id,
      questions: [{ prompt: 'Why this job?', seconds: 60 }],
      expiresAt: DateTime.now().plus({ days: 14 }),
    })
    const referral = await Referral.create({
      applicationId: application.id,
      amount: 500,
      currency: 'EUR',
      stayDays: 90,
      status: 'waiting',
      hiredAt: DateTime.now().minus({ days: 91 }),
      confirmFrom: DateTime.now().minus({ days: 1 }),
    })
    await setBudget(company.id, 0)
    const budget = await budgetOf(company.id)
    const webhook = await Webhook.create({
      companyId: company.id,
      url: 'https://hr.example.com/hook',
      events: [],
      secret: 'sealed',
      offAt: DateTime.now(),
      offReason: 'failing',
    })

    const project = await Project.create({
      companyId: company.id,
      title: 'Secret project',
      description: 'Move the secret harbour.',
      places: 2,
      startsOn: '2099-03-01',
      endsOn: null,
      skills: [],
      revision: 1,
    })
    const person = await ProjectPerson.create({
      projectId: project.id,
      candidateId: candidate.id,
      status: 'offered',
      expiresAt: DateTime.now().plus({ days: 7 }),
      offers: 1,
      unanswered: 0,
    })
    const offer = { person, user: candidate, project, company }
    /** One with a list before the start: a text to read, and a document that waits. */
    const listed = await Project.create({
      companyId: company.id,
      title: "Secret harbour & O'Neill",
      description: 'Move the secret harbour.',
      places: 2,
      startsOn: '2099-03-01',
      endsOn: null,
      skills: [],
      revision: 1,
    })
    const placed = await ProjectPerson.create({
      projectId: listed.id,
      candidateId: candidate.id,
      status: 'placed',
      offers: 1,
      unanswered: 0,
    })
    const [, handedIn] = await ProjectStep.createMany(
      (['read', 'document'] as const).map((kind, index) => ({
        projectId: listed.id,
        kind,
        title: 'Secret step',
        body: 'Secret text',
        position: index + 1,
        revision: 1,
        validFrom: 1,
        askedAt: DateTime.now(),
      }))
    )
    await ProjectDocument.create({
      stepId: handedIn.id,
      personId: placed.id,
      status: 'waiting',
      name: 'secret.pdf',
      type: 'pdf',
      size: 1000,
      fileKey: `project-documents/${randomUUID()}.pdf`,
    })
    const offerData = {
      applicationId: application.id,
      role: job.title,
      kind: 'employee' as const,
      payCents: 100,
      payCurrency: 'EUR',
      payPeriod: 'hour' as const,
      hoursPerWeek: 40,
      startDate: DateTime.now().plus({ days: 30 }),
      validUntil: DateTime.now().plus({ days: 7 }),
      body: 'Secret text',
      record: '{}',
      recordHash: 'hash',
      signing: 'typed',
      sentAt: DateTime.now(),
      expiresAt: DateTime.now().plus({ days: 8 }),
    }
    await application.job.load('company')
    const sentOffer = await Offer.create({ ...offerData, status: 'sent', version: 2 })
    const declined = await Offer.create({ ...offerData, status: 'declined', version: 1 })

    /** One talk with times on offer that do not suit, and one that is booked. */
    const createTalk = async (applicationId: number, booked: boolean) => {
      const { id } = await Talk.create({
        applicationId,
        minutes: 30,
        placeKind: 'link',
        place: 'https://meet.example/a?b=1&c=2',
        uid: randomUUID(),
        teamZone: 'Europe/Berlin',
        askedAt: booked ? null : DateTime.now(),
      })
      const startsAt = DateTime.now().plus({ days: 3 }).startOf('minute')
      const endsAt = startsAt.plus({ minutes: 30 })
      const slot = await TalkSlot.create({ talkId: id, startsAt, endsAt })
      await db.table('talk_people').insert({ talk_id: id, user_id: owner.id })
      if (booked) {
        const now = DateTime.now().startOf('second').toJSDate()
        await Talk.query()
          .where('id', id)
          .update({ status: 'booked', slot_id: slot.id, revision: 1, revised_at: now })
      }
      return talkQuery().where('id', id).firstOrFail()
    }
    const talk = await createTalk(application.id, true)
    const another = await createApplication(await createJob(company, { title: 'Secret Cook' }))
    const openTalk = await createTalk(another.id, false)
    const cancelled = await TalkCancelledNotification.make({
      talkId: talk.id,
      applicationId: application.id,
      uid: talk.uid,
      revision: 1,
      time: {
        from: talk.booked!.startsAt.toISO()!,
        to: talk.booked!.endsAt.toISO()!,
        stamp: talk.revisedAt!.toISO()!,
      },
      zone: 'Europe/Berlin',
      why: 'moved',
      party: 'candidate',
    })
    const engagement = await Engagement.create({
      companyId: company.id,
      applicationId: application.id,
      contractorId: candidate.id,
      title: 'Secret Writer',
      currency: 'EUR',
      weeklyLimitMinutes: 2400,
      startsOn: '2027-03-01',
      endsOn: null,
      timeZone: 'UTC',
    })
    await EngagementRate.create({ engagementId: engagement.id, startsOn: '2027-03-01', rate: 4250 })
    await engagement.load('rates')
    const week = { engagementId: engagement.id, correction: 0, version: 3, minutes: 60 }
    await Timesheet.create({ ...week, weekStartsOn: '2027-03-01', status: 'submitted' })
    const returned = await Timesheet.create({
      ...week,
      weekStartsOn: '2027-03-08',
      status: 'returned',
      returnReason: 'Not in secret, please.',
    })
    await createUser({ role: 'admin' })
    const invoice = await Invoice.create({
      companyId: company.id,
      engagementId: engagement.id,
      contractorId: candidate.id,
      issuedById: owner.id,
      test: false,
      number: 1,
      label: 'C1-0001',
      companyName: company.name,
      companyDetails: 'Secret Street 1',
      contractorName: candidate.fullName,
      contractorDetails: '',
      title: 'Secret Writer',
      currency: 'EUR',
      subtotal: 68_000,
      fee: 0,
      total: 68_000,
      feeBasisPoints: 0,
      issuedAt: DateTime.now(),
      status: 'open',
    })

    /** An interview that was judged, and a request to look at it again. */
    const judgedJob = await createJob(company, { title: 'Secret Clerk' })
    const judgedApplication = await createApplication(judgedJob, await createUser(), 'rejected')
    await judgedApplication.load('job', (q) => q.preload('company'))
    const judgedInterview = await Interview.create({
      applicationId: judgedApplication.id,
      status: 'finished',
      expiresAt: DateTime.now(),
      finishedAt: DateTime.now(),
    })
    await InterviewScorecard.create({
      interviewId: judgedInterview.id,
      topics: [],
      scoredAt: DateTime.now(),
      tries: 0,
    })
    const lookAgain = await LookAgainRequest.create({
      interviewId: judgedInterview.id,
      reason: 'Secret reason',
      askedAt: DateTime.now(),
      dueAt: DateTime.now().plus({ days: 14 }),
      aboutScoredAt: DateTime.now(),
      scoresBefore: [],
      judgedBy: [],
    })
    const item = await Notification.create({
      userId: candidate.id,
      mail: 'application_status',
      data: { applicationId: application.id, status: 'interview' },
      path: '/applications',
      reference: 'one',
    })

    const originals: QueuedMail[] = [
      await EngagementUpdateNotification.about(engagement, 'started'),
      (await InvoiceUpdateNotification.about(invoice.id, 'issued'))!,
      (await MoneyProblemNotification.about(invoice.id, 'refund'))!,
      (await TimesheetDecisionNotification.about(returned.id))!,
      (await TimesheetReminderNotification.forWeek(engagement.id, '2027-03-15'))!,
      (await TimesheetsWaitingNotification.forCompany(company.id))!,
      new AdvertEndingNotification(everyone, {
        id: job.id,
        title: job.title,
        endsOn: job.expiresAt!.toFormat('d LLLL yyyy'),
        applicants: 1,
      }),
      new ApplicationReceivedNotification(candidate.email, {
        ...names,
        applicationId: application.id,
      }),
      new ApplicationStatusNotification(application, company, 'rejected'),
      new ApplicationWithdrawnNotification(everyone, job, application.id),
      (await BillingNotification.about(company.id, 'ended'))!,
      new CompanyInvitationNotification(invitation, company, owner, token),
      new ContactAcceptedNotification(everyone, job.title, request.id, request.kind),
      new ContactRequestNotification(candidate.email, {
        ...names,
        kind: request.kind,
        days: CONTACT_LIMITS.answerDays,
        requestId: request.id,
      }),
      new ExerciseInvitationNotification(candidate.email, {
        ...names,
        minutes: 45,
        until: attempt.expiresAt,
        started: false,
        attemptId: attempt.id,
      }),
      new ExerciseUpdateNotification(everyone, job.title, application.id, 'declined'),
      new InterviewInvitationNotification(candidate.email, {
        ...names,
        minutes: 30,
        until: interview.expiresAt,
        started: false,
        interviewId: interview.id,
      }),
      new InterviewUpdateNotification(everyone, job.title, application.id, 'finished'),
      new InterviewJudgementNotification(judgedApplication, judgedInterview.id, 'released'),
      new LookAgainNotification(everyone, judgedApplication, lookAgain, 'asked'),
      new JobAlertDigest(alert, candidate.email, [job], true),
      new PersonAnswerNotification(candidate.email, {
        ...names,
        userId: candidate.id,
        answer: 'interview',
        until: interview.expiresAt,
        interviewId: interview.id,
      }),
      new TalkBookedNotification(talk, viewOf(talk, owner.id)!, 'booked'),
      cancelled!,
      new TalkInvitationNotification(viewOf(openTalk, 'candidate')!, {
        talkId: openTalk.id,
        minutes: 30,
        more: false,
      }),
      new TalkReminderNotification(talk, viewOf(talk, 'candidate')!),
      new TalkTimesWantedNotification([owner.email], openTalk),
      new VideoAnswersSentNotification(everyone, job.title, application.id),
      new VideoInvitationNotification(candidate.email, {
        ...names,
        questions: 1,
        until: video.expiresAt,
        requestId: video.id,
      }),
      new LlmBudgetNotification([owner.email], company, budget),
      new ModerationNotification([owner.email], company, { kind: 'job_restored', job: 'Cook' }),
      new NewApplicationNotification(everyone, job, application.id),
      (await NotificationSummary.about(candidate.id, [item.id]))!,
      new OfferAnswerNotification(everyone, job.title, declined),
      new OfferNotification(candidate.email, 'sent', sentOffer, application),
      new PasswordResetNotification(candidate, resetToken),
      new ReferralConfirmNotification(everyone, {
        referralId: referral.id,
        job: job.title,
        stayDays: 90,
      }),
      new ProjectNewsNotification({ ...offer, news: 'new_dates' }),
      new ProjectOfferNotification(offer),
      new ProjectTeamNotification(everyone, project, 'place_open'),
      new StartDocumentsNotification(everyone, listed),
      (await StartNewsNotification.about(placed.id, null))!,
      (await StartReminderNotification.about(candidate.id))!,
      new VerifyEmailNotification(candidate),
      new WebhookOffNotification([owner.email], webhook),
    ]
    const files = await readdir(app.makePath('app/mails'))
    assert.lengthOf(originals, files.length)

    /** Everything of an email but the time in a signed link. */
    const written = async (message: BaseMail) => {
      await message.buildWithContents()
      const text = JSON.stringify(message.message.toObject().message)
      return text.replace(/signature=[\w.%-]+/g, 'signature=')
    }

    for (const original of originals) {
      await db.from('background_jobs').delete()
      await mail.sendLater(original)
      const [row] = await rows()
      const stored = JSON.stringify(row.payload)
      for (const secret of ['ecret', '@', token, resetToken]) {
        assert.notInclude(stored, secret, original.queueName)
      }
      const { mails } = mail.fake()
      const [result] = await drainJobs()
      assert.equal(result.result, 'sent', original.queueName)
      mails.assertSentCount(1)
      const [again] = mails.sent()
      // What belongs at the bell has a page to lead to, and only ids in it.
      const path = (again as QueuedMail).path
      const items = await Notification.query().where('mail', original.queueName).orderBy('id')
      if (isAtBell(original.queueName)) {
        assert.match(path ?? '', /^\/[\w/-]+(#[\w-]+)?$/, original.queueName)
        assert.isNotEmpty(items, original.queueName)
      } else {
        assert.isEmpty(items, original.queueName)
      }
      again.message.nodeMailerMessage.messageId = undefined
      // The fake adds the sender of the config.
      again.message.nodeMailerMessage.from = undefined
      assert.equal(await written(again), await written(original))
      // HTML has to be escaped, and plain text must not be.
      assert.notMatch(String(original.message.toObject().message.text), /&(amp|lt|gt|quot|#\d+);/)
      mail.restore()
    }
  })
})

test.group('Background jobs: several workers', (group) => {
  // Without a transaction around the test, because a worker has to see what
  // another one has committed.
  group.each.teardown(async () => {
    await db.from('background_jobs').delete()
  })

  const until = async (done: () => boolean | Promise<boolean>) => {
    for (let i = 0; i < 1000; i++) {
      if (await done()) return
      await sleep(10)
    }
    throw new Error('It never happened')
  }
  const finished = async (count: number) => {
    const done = await rows().where('status', 'done')
    return done.length === count
  }

  test('a job of a transaction is there when it commits, and never when it does not', async ({
    assert,
  }) => {
    const job = probe()
    await db.transaction(async (trx) => {
      await job.add({ n: 1 }, { client: trx })
      assert.lengthOf(await workOff(new Date(), [job]), 0)
    })
    assert.lengthOf(await workOff(new Date(), [job]), 1)
    await db
      .transaction(async (trx) => {
        await job.add({ n: 2 }, { client: trx })
        throw new Error('no')
      })
      .catch(() => {})
    assert.lengthOf(await workOff(new Date(), [job]), 0)
  })

  test('two schedulers at once queue one digest', async ({ assert }) => {
    const { company, owner } = await createCompany()
    const candidate = await createUser()
    try {
      await createJob(company, {
        title: 'Xylophonist',
        publishedAt: DateTime.now().minus({ hours: 1 }),
      })
      const alert = await JobAlert.create({
        userId: candidate.id,
        name: 'Music',
        query: 'q=xylophonist',
        frequency: 'daily',
      })
      const created = DateTime.now().minus({ days: 2 }).toJSDate()
      await db.from('job_alerts').where('id', alert.id).update({ created_at: created })
      const sent = await Promise.all([sendDueAlerts(), sendDueAlerts()])
      assert.deepEqual(sent.sort(), [0, 1])
      assert.lengthOf(await rows(), 1)
    } finally {
      await db.from('companies').where('id', company.id).delete()
      await db.from('users').whereIn('id', [owner.id, candidate.id]).delete()
    }
  })

  test('two workers do everything once', async ({ assert }) => {
    const runs: number[] = []
    const job = probe({
      run: async ({ n }) => {
        runs.push(n!)
        await sleep(5)
      },
    })
    for (let n = 0; n < 30; n++) await job.add({ n })
    const workers = [new Worker([job]), new Worker([job])]
    for (const worker of workers) worker.start()
    await until(() => finished(30))
    await Promise.all(workers.map((worker) => worker.stop()))
    assert.deepEqual(
      runs.sort((a, b) => a - b),
      Array.from({ length: 30 }, (_, n) => n)
    )
  })

  test('one connection is asked once at a time, by all workers, and holds nothing else up', async ({
    assert,
  }) => {
    let asking = 0
    let most = 0
    let quickIsDone = () => {}
    const quickDone = new Promise<void>((resolve) => (quickIsDone = resolve))
    const ask = async () => {
      asking += 1
      most = Math.max(most, asking)
      // The first one only comes back once the quick job has overtaken it.
      await quickDone
      await sleep(20)
      asking -= 1
    }
    // Two purposes with the same connection, here none, which counts as one.
    const kinds = [
      probe({ purpose: 'scoring', run: ask }, 'probe_a'),
      probe({ purpose: 'cv_import', run: ask }, 'probe_b'),
      probe({ run: async () => quickIsDone() }),
    ]
    for (let n = 0; n < 3; n++) {
      await kinds[0].add({})
      await kinds[1].add({})
    }
    const workers = [new Worker(kinds), new Worker(kinds)]
    for (const worker of workers) worker.start()
    await until(() => asking > 0)
    // Long enough for the other worker to look as well.
    await sleep(1200)
    await kinds[2].add({})
    await until(() => finished(7))
    await Promise.all(workers.map((worker) => worker.stop()))
    assert.equal(most, 1)
  }).timeout(20_000)

  test('a stopping worker finishes what it can and leaves the rest', async ({ assert }) => {
    let started = 0
    let release = () => {}
    const forever = new Promise<void>((resolve) => (release = resolve))
    const job = probe({
      run: async ({ n }) => {
        started += 1
        if (n === 1) await sleep(50)
        else await forever
      },
    })
    await job.add({ n: 1 })
    await job.add({ n: 2 })
    const worker = new Worker([job])
    worker.start()
    await until(() => started === 2)
    assert.equal(await worker.stop(200), 1)
    await job.add({ n: 3 })
    await sleep(50)
    const [short, long, late] = await rows()
    assert.equal(short.status, 'done')
    // The try does not count, and the claim runs out by itself.
    assert.deepInclude(long, { status: 'running', attempts: 0 })
    assert.equal(late.status, 'waiting')
    release()
    await until(() => finished(2))
  })
})

test.group('Background jobs: the admin page', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('shows what failed without saying whose it is, and tries it again', async ({
    client,
    assert,
  }) => {
    const admin = await createUser({ role: 'admin' })
    const candidate = await createUser({ verified: false, fullName: 'Ana Secretname' })
    await mail.sendLater(new VerifyEmailNotification(candidate))
    await mail.sendLater(new VerifyEmailNotification(candidate))
    await db
      .from('background_jobs')
      .update({ status: 'failed', attempts: 4, last_error: 'ECONNECTION' })
    const [first] = await rows()

    const page = await client.get('/admin/background').withInertia().loginAs(admin)
    const props = page.inertiaProps as any
    assert.deepEqual(props.counts, [{ kind: 'mail', status: 'failed', total: 2 }])
    assert.deepInclude(props.failed[1], {
      id: Number(first.id),
      mail: 'verify_email',
      attempts: 4,
      error: 'ECONNECTION',
    })
    assert.notInclude(JSON.stringify([props.counts, props.failed]), candidate.email)

    const retry = (path: string) =>
      client.post(`/admin/background${path}`).withCsrfToken().loginAs(admin).redirects(0)
    await retry(`/${first.id}/retry`)
    const [again, other] = await rows()
    assert.deepInclude(again, { status: 'waiting', attempts: 0 })
    assert.equal(other.status, 'failed')
    await retry('/retry')
    assert.lengthOf(await rows().where('status', 'waiting'), 2)
    const nothing = await retry('/retry')
    assert.isString(nothing.flashMessage('error'))
    assert.lengthOf(await AuditLog.query().where('action', 'admin.background_retry'), 2)
  })

  test('is for admins only', async ({ client, assert }) => {
    const { owner } = await createCompany()
    for (const user of [owner, await createUser()]) {
      const page = await client.get('/admin/background').loginAs(user).redirects(0)
      assert.include([302, 403, 404], page.status())
      const retry = await client
        .post('/admin/background/retry')
        .withCsrfToken()
        .loginAs(user)
        .redirects(0)
      assert.include([302, 403, 404], retry.status())
    }
    const guest = await client.get('/admin/background').redirects(0)
    guest.assertStatus(302)
  })
})
