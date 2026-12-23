import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import { DateTime } from 'luxon'
import mail from '@adonisjs/mail/services/main'
import testUtils from '@adonisjs/core/services/test_utils'
import Application, { type ApplicationStatus } from '#models/application'
import ApplicationStatusChange from '#models/application_status_change'
import CodingAttempt from '#models/coding_attempt'
import Interview from '#models/interview'
import Job from '#models/job'
import type User from '#models/user'
import VideoRequest from '#models/video_request'
import type { HiringReport, StepNumbers } from '#domain/hiring_report'
import { deleteAccount } from '#services/account_deletion'
import { createHouseCompany } from '#services/house_service'
import { addMember, createApplication, createCompany, createJob, createUser } from '#tests/helpers'

type Props = {
  period: string
  jobId: number | null
  jobs: Array<{ id: number; title: string; since: string | null }>
  verdict: { stage: string | null; text: string }
  report: Omit<HiringReport, 'waiting'> & {
    waiting: Omit<HiringReport['waiting'], 'longest'> & {
      longest: Array<{ id: number; stage: string; name: string; job: string; days: number }>
    }
  }
  steps: StepNumbers[]
}

const ago = (days: number) => DateTime.now().minus({ days })

/** An applicant with a history: `went(job, 20, ['reviewing', 12])`, in days ago. */
async function went(
  job: Job,
  applied: number,
  moves: Array<[ApplicationStatus, number]> = [],
  user?: User
) {
  const application = await createApplication(job, user, moves.at(-1)?.[0] ?? 'new')
  await Application.query()
    .where('id', application.id)
    .update({ created_at: ago(applied).toSQL() })
  let from: ApplicationStatus | null = null
  for (const [to, at] of [['new', applied] as [ApplicationStatus, number], ...moves]) {
    await ApplicationStatusChange.create({
      applicationId: application.id,
      fromStatus: from,
      toStatus: to,
      createdAt: ago(at),
    })
    from = to
  }
  return application.refresh()
}

async function open(client: ApiClient, user: User, query = '') {
  const response = await client.get(`/employer/hiring${query}`).withInertia().loginAs(user)
  response.assertStatus(200)
  return response.inertiaProps as unknown as Props
}

test.group('Where hiring gets stuck', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('a company without adverts gets an empty page', async ({ client, assert }) => {
    const { owner } = await createCompany()
    const props = await open(client, owner)
    assert.equal(props.verdict.text, 'Nobody applied in this period.')
    assert.deepEqual(props.jobs, [])
    assert.deepEqual(props.steps, [])
    assert.lengthOf(props.report.months, 6)
    const all = await open(client, owner, '?period=all')
    assert.lengthOf(all.report.months, 1)
  })

  test('counts the own applicants, all together and per advert', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const [one, two] = [await createJob(company), await createJob(company, { title: 'Designer' })]
    const draft = await createJob(company, { status: 'draft' })
    await went(one, 20, [['reviewing', 12]])
    await went(two, 9)
    const other = await createCompany()
    await went(await createJob(other.company), 30)

    const all = await open(client, owner, '?period=12')
    assert.equal(all.report.applied, 2)
    assert.deepEqual(
      all.jobs.map((job) => job.id),
      [two.id, one.id]
    )
    assert.closeTo(all.report.stages[0].times.half!.days, 8, 0.01)
    assert.deepEqual(
      all.report.waiting.longest.map((row) => [row.job, Math.round(row.days)]),
      [
        ['Backend Developer', 12],
        ['Designer', 9],
      ]
    )
    // A member sees the same as an owner.
    const asMember = await open(client, await addMember(company))
    assert.lengthOf(asMember.jobs, 2)

    const single = await open(client, owner, `?job=${two.id}&period=12`)
    assert.equal(single.jobId, two.id)
    assert.equal(single.report.applied, 1)
    assert.lengthOf(single.jobs, 2)
    const unknown = await client.get(`/employer/hiring?job=${draft.id}`).loginAs(owner)
    unknown.assertStatus(404)
  })

  test("another company's advert is not found", async ({ client }) => {
    const mine = await createCompany()
    const theirs = await createCompany()
    const job = await createJob(theirs.company)
    await went(job, 5)
    for (const path of ['/employer/hiring', '/employer/hiring.csv']) {
      for (const id of [job.id, 999_999_999, 'x']) {
        const response = await client.get(`${path}?job=${id}`).loginAs(mine.owner)
        response.assertStatus(404)
      }
    }
  })

  test('candidates, visitors and admins without a company are kept out', async ({
    client,
    assert,
  }) => {
    for (const user of [await createUser(), await createUser({ role: 'admin' }), null]) {
      for (const path of ['/employer/hiring', '/employer/hiring.csv']) {
        const request = client.get(path).redirects(0)
        if (user) request.loginAs(user)
        const response = await request
        assert.notEqual(response.status(), 200)
      }
    }
  })

  test('admins see it for the house company', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    const house = (await createHouseCompany({ name: 'Our Board' }))!
    const job = await createJob(house)
    await went(job, 3)
    const other = await createCompany()
    const elsewhere = await createJob(other.company)
    const props = await open(client, admin)
    assert.deepEqual(
      props.jobs.map((row) => row.id),
      [job.id]
    )
    const refused = await client.get(`/employer/hiring?job=${elsewhere.id}`).loginAs(admin)
    refused.assertStatus(404)
  })

  test('who applied before the period only counts where they wait or were hired', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    await went(job, 400, [
      ['offer', 20],
      ['hired', 1],
    ])
    await went(job, 400, [['rejected', 1]])
    await went(job, 400)
    // The first of the month would put yesterday in the month before; three
    // months are long enough either way.
    const { report } = await open(client, owner, '?period=3')
    assert.equal(report.applied, 0)
    assert.equal(report.hired, 1)
    assert.closeTo(report.toHire.half!.days, 399, 0.01)
    assert.equal(report.waiting.stages[0].count, 1)
    const all = await open(client, owner, '?period=all')
    assert.equal(all.report.applied, 3)
  })

  test('a move and a withdrawal through the app end up in the numbers', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()
    const application = await went(job, 10, [], candidate)
    const move = (status: string) =>
      client
        .post(`/employer/applications/${application.id}/status`)
        .form({ status })
        .withCsrfToken()
        .loginAs(owner)
    await move('rejected')
    // The wrong button.
    await move('reviewing')
    await client.post(`/applications/${application.id}/withdraw`).withCsrfToken().loginAs(candidate)

    const { report } = await open(client, owner, '?period=all')
    const [asNew, reviewing] = report.stages
    assert.include(asNew, { came: 1, wentOn: 1, rejected: 0 })
    assert.closeTo(asNew.times.half!.days, 10, 0.01)
    assert.include(reviewing, { came: 1, wentOn: 0, rejected: 0, left: 1 })
    assert.equal(report.waiting.stages[1].count, 0)
  })

  test('a deleted account still counts, waits no longer and has no link', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser({ fullName: 'Vera Vanished' })
    const application = await went(job, 10, [['reviewing', 6]], candidate)
    await deleteAccount(candidate)

    const props = await open(client, owner, '?period=all')
    assert.equal(props.report.applied, 1)
    assert.include(props.report.stages[1], { came: 1, open: 0, left: 1 })
    assert.deepEqual(props.report.waiting.longest, [])
    assert.equal(props.report.waiting.gone, 1)
    assert.notInclude(JSON.stringify(props), 'Vera')
    assert.notInclude(JSON.stringify(props.report.waiting), String(application.id))
  })

  test('nothing about the team reaches the page or the file', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const recruiter = await addMember(company)
    recruiter.fullName = 'Rita Recruiter'
    await recruiter.save()
    const application = await went(job, 10, [['reviewing', 6]])
    await ApplicationStatusChange.query()
      .where('application_id', application.id)
      .update({ changed_by_id: recruiter.id })

    const { report, steps, verdict, jobs } = await open(client, owner, '?period=all')
    assert.notInclude(JSON.stringify([report, steps, verdict, jobs]), 'Rita')
    const file = await client.get('/employer/hiring.csv?period=all').loginAs(owner)
    file.assertStatus(200)
    file.assertHeader('content-type', 'text/csv; charset=utf-8')
    file.assertHeader(
      'content-disposition',
      'attachment; filename="hiring-all-adverts-all-time.csv"'
    )
    const text = file.text()
    assert.notInclude(text, 'Rita')
    assert.notInclude(text, application.candidateName)
    assert.include(text, 'Stages,New,Came into it,1,')
    assert.include(text, 'Waiting now,Reviewing,Longest wait in days,6,,1,')
  })

  test('putting an advert back up keeps its first day, a copy starts anew', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company, { status: 'draft' })
    const press = (id: number, action: string) =>
      client.post(`/employer/jobs/${id}/${action}`).withCsrfToken().loginAs(owner)
    await press(job.id, 'publish')
    await job.refresh()
    assert.isNotNull(job.firstPublishedAt)
    job.firstPublishedAt = ago(50)
    await job.save()
    await press(job.id, 'close')
    await press(job.id, 'reopen')
    await job.refresh()
    assert.isTrue(job.publishedAt! > ago(1))
    assert.equal(Math.round(-job.firstPublishedAt!.diffNow('days').days), 50)
    await press(job.id, 'duplicate')
    const copy = await Job.query()
      .where('company_id', company.id)
      .orderBy('id', 'desc')
      .firstOrFail()
    assert.notEqual(copy.id, job.id)
    assert.isNull(copy.firstPublishedAt)

    await went(job, 30, [
      ['offer', 12],
      ['hired', 10],
    ])
    const { report } = await open(client, owner, '?period=all')
    assert.closeTo(report.toHire.half!.days, 20, 0.01)
    assert.closeTo(report.fromAdvert.half!.days, 40, 0.01)
  })

  test('interviews, exercises and video questions by how they ended', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const waiting = await went(job, 40)
    const ranOut = await went(job, 40)
    const finished = await went(job, 40)
    const rejectedFirst = await went(job, 40, [['rejected', 30]])
    const rejectedLater = await went(job, 40, [['rejected', 5]])
    const invite = (application: Application, expires: number, more: Partial<Interview> = {}) =>
      Interview.create({
        applicationId: application.id,
        status: 'invited',
        termsVersion: 1,
        expiresAt: ago(expires),
        ...more,
      })
    await invite(waiting, -3)
    await invite(ranOut, 20)
    await invite(finished, 20, {
      status: 'finished',
      endReason: 'complete',
      startedAt: ago(25),
      finishedAt: ago(25),
    })
    await invite(rejectedFirst, 20)
    await invite(rejectedLater, 20)
    await CodingAttempt.create({
      applicationId: waiting.id,
      status: 'declined',
      termsVersion: 1,
      expiresAt: ago(1),
      declinedAt: ago(2),
    })
    await VideoRequest.create({
      applicationId: waiting.id,
      questions: [],
      expiresAt: ago(3),
      sentAt: ago(5),
    })

    const { steps } = await open(client, owner, '?period=all')
    const [interview, exercise, video] = steps
    assert.deepEqual(interview, {
      kind: 'interview',
      sent: 5,
      started: 1,
      finished: 1,
      stopped: 0,
      expired: 2,
      declined: 0,
      closed: 1,
      open: 1,
    })
    assert.include(exercise, { kind: 'exercise', sent: 1, started: 0, declined: 1 })
    assert.include(video, { kind: 'video', sent: 1, started: null, finished: 1 })
  })

  test('the sentence names the slow stage', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    for (let index = 0; index < 11; index++) {
      await went(job, 30, [
        ['reviewing', 29],
        ['rejected', 9],
      ])
    }
    const { verdict } = await open(client, owner, '?period=all')
    assert.equal(verdict.stage, 'reviewing')
    assert.match(verdict.text, /^It gets stuck in Reviewing: .* 20 days or longer\./)
  })

  test('a period that does not exist is six months', async ({ client, assert }) => {
    const { owner } = await createCompany()
    for (const query of ['?period=99', '?period[]=3&job=']) {
      const { period } = await open(client, owner, query)
      assert.equal(period, '6')
    }
  })
})
