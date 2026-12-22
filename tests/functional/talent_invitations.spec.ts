import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { ApiClient } from '@japa/api-client'
import Application from '#models/application'
import ApplicationAnswer from '#models/application_answer'
import AuditLog from '#models/audit_log'
import CandidateProfile from '#models/candidate_profile'
import type Company from '#models/company'
import ContactRequest from '#models/contact_request'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import type Job from '#models/job'
import ScreeningQuestion from '#models/screening_question'
import Tag from '#models/tag'
import TalentProfile from '#models/talent_profile'
import type User from '#models/user'
import ApplicationReceivedNotification from '#mails/application_received_notification'
import ContactAcceptedNotification from '#mails/contact_accepted_notification'
import ContactRequestNotification from '#mails/contact_request_notification'
import NewApplicationNotification from '#mails/new_application_notification'
import type { RequestKind } from '#domain/contact_requests'
import { makeSnapshot } from '#domain/profile'
import type { ShortlistRow } from '#presenters/shortlist_presenter'
import { cvExists } from '#services/cv_storage'
import { addExperience, addSkill, loadStructuredProfile } from '#services/profile_service'
import { setCompanyHidden, switchOff, switchOn } from '#services/talent_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  fakeLlm,
} from '#tests/helpers'

const message = 'Your work on bookings is close to what we do.'

/** A candidate in the pool, with a surname that must not get out. */
async function createTalent(skills: Array<[name: string, years?: number]> = [['TypeScript', 6]]) {
  const user = await createUser({ fullName: 'Casey Secretname' })
  await CandidateProfile.create({
    userId: user.id,
    headline: 'Backend developer',
    location: 'Secretcity, Netherlands',
    phone: '+31 6 1234 5678',
  })
  for (const [name, years] of skills) await addSkill(user.id, { name, years })
  await addExperience(user.id, {
    title: 'Developer',
    company: 'Secretfirm BV',
    startMonth: '2020-03',
  })
  await switchOn(user)
  const { publicId } = await TalentProfile.findOrFail(user.id)
  return { user, publicId }
}

async function createHiring(tags = ['TypeScript', 'PostgreSQL']) {
  const { company, owner } = await createCompany()
  const job = await createJob(company)
  await tagJob(job, tags)
  return { company, owner, job }
}

async function tagJob(job: Job, names: string[]) {
  const tags = await Tag.findOrCreateMany(names)
  await job.related('tags').sync(tags.map((tag) => tag.id))
}

function post(client: ApiClient, user: User, url: string, body = {}) {
  return client.post(url).json(body).withCsrfToken().loginAs(user).redirects(0)
}

function inviteTo(
  client: ApiClient,
  member: User,
  publicId: string,
  job: Job,
  kind: RequestKind = 'apply'
) {
  return post(client, member, `/employer/talent/${publicId}/requests`, {
    jobId: job.id,
    kind,
    message,
  })
}

/** Somebody from the pool with an invitation of a company. */
async function createInvited(client: ApiClient, kind: RequestKind = 'apply') {
  const hiring = await createHiring()
  const talent = await createTalent()
  if (kind === 'interview') await createGuide(hiring.job)
  await inviteTo(client, hiring.owner, talent.publicId, hiring.job, kind)
  const request = await ContactRequest.findByOrFail('candidate_id', talent.user.id)
  const answer = (body = {}, how: 'accept' | 'decline' = 'accept') =>
    post(client, talent.user, `/contact-requests/${request.id}/${how}`, body)
  return { ...hiring, ...talent, request, answer }
}

function createGuide(job: Job, overrides: Partial<InterviewGuide> = {}) {
  return InterviewGuide.create({
    jobId: job.id,
    enabled: true,
    inviteEveryone: false,
    topics: ['One', 'Two', 'Three'].map((title) => ({ title, lookFor: null })),
    minutes: 30,
    maxQuestions: 9,
    ...overrides,
  })
}

type ShortlistProps = {
  isOpen: boolean
  counts: { applicants: number; pool: number }
  unknown: number
  rows: ShortlistRow[]
}

async function shortlist(client: ApiClient, member: User, job: Job, query = '') {
  const response = await client
    .get(`/employer/jobs/${job.id}/shortlist${query}`)
    .withInertia()
    .loginAs(member)
  response.assertStatus(200)
  return response.inertiaProps as ShortlistProps
}

async function companySees(client: ApiClient, member: User) {
  const page = await client.get('/employer/contact-requests').withInertia().loginAs(member)
  return (page.inertiaProps as { requests: Array<Record<string, any>> }).requests
}

function setup(group: any) {
  group.each.setup(async () => {
    const rollback = await testUtils.db().withGlobalTransaction()
    mail.fake()
    return async () => {
      mail.restore()
      await rollback()
    }
  })
}

test.group('Shortlist', (group) => {
  setup(group)

  test('applicants and people from the pool, best match first', async ({ client, assert }) => {
    const { owner, job } = await createHiring()
    const good = await createTalent([['TypeScript', 6], ['PostgreSQL']])
    const half = await createTalent([['TypeScript']])
    await createTalent([['Figma']])
    const applicant = await createUser({ fullName: 'Ana Pop' })
    await addSkill(applicant.id, { name: 'PostgreSQL' })
    const known = await createApplication(job, applicant)
    await known
      .merge({ profileSnapshot: makeSnapshot(await loadStructuredProfile(applicant.id)) })
      .save()
    const unknown = await createApplication(job)
    for (const status of ['rejected', 'withdrawn', 'hired'] as const) {
      await createApplication(job, undefined, status)
    }

    const page = await shortlist(client, owner, job)
    assert.deepEqual(page.counts, { applicants: 2, pool: 2 })
    assert.equal(page.unknown, 1)
    assert.deepEqual(
      page.rows.map((row) => (row.type === 'pool' ? row.candidate.id : row.id)),
      [good.publicId, half.publicId, known.id, unknown.id]
    )

    // The same line as in the pool would show who somebody there is.
    assert.notInclude(
      JSON.stringify(page.rows.filter((row) => row.type === 'applicant')),
      'headline'
    )

    const only = async (part: string) => {
      const { rows } = await shortlist(client, owner, job, `?show=${part}`)
      return rows.map((row) => row.type)
    }
    assert.deepEqual(await only('applicants'), ['applicant', 'applicant'])
    assert.deepEqual(await only('pool'), ['pool', 'pool'])
  })

  test('nothing tells who somebody from the pool is', async ({ client, assert }) => {
    const { owner, job } = await createHiring(['TypeScript', 'Casey Secretname'])
    const { user, publicId } = await createTalent([['TypeScript', 6], ['Casey Secretname']])
    const page = await client.get(`/employer/jobs/${job.id}/shortlist`).loginAs(owner)
    page.assertStatus(200)
    assert.include(page.text(), publicId)
    assert.notInclude(page.text(), user.email)
    const { rows } = await shortlist(client, owner, job)
    assert.sameMembers(Object.keys(rows[0]), ['type', 'candidate', 'asked', 'match'])
    assert.notInclude(JSON.stringify(rows), `${user.id},`)
    // The withheld skill is missing for the company, as in the profile.
    const { candidate, match } = rows[0] as Extract<ShortlistRow, { type: 'pool' }>
    assert.notMatch(JSON.stringify(candidate), /secret/i)
    assert.include(match.known && match.reasons[0], { matched: 1, total: 2 })

    // With only that skill in common they are not on it at all.
    await tagJob(job, ['Casey Secretname'])
    const { counts } = await shortlist(client, owner, job)
    assert.equal(counts.pool, 0)
  })

  test('somebody who applied as well is on it twice, without a word about it', async ({
    client,
    assert,
  }) => {
    const { owner, job } = await createHiring()
    const { user, publicId } = await createTalent()
    const before = await shortlist(client, owner, job)
    await createApplication(job, user)
    const after = await shortlist(client, owner, job)
    assert.deepEqual(after.counts, { applicants: 1, pool: 1 })
    assert.deepEqual(
      after.rows.filter((row) => row.type === 'pool'),
      before.rows
    )
    assert.equal(
      after.rows.flatMap((row) => (row.type === 'pool' ? [row.candidate.id] : []))[0],
      publicId
    )
  })

  test('who hides or switched off is not on it, nor anybody on a closed advert', async ({
    client,
    assert,
  }) => {
    const { company, owner, job } = await createHiring()
    const { user } = await createTalent()
    const inPool = async () => {
      const { counts, isOpen } = await shortlist(client, owner, job)
      assert.equal(isOpen, job.status === 'published')
      return counts.pool
    }
    assert.equal(await inPool(), 1)
    await setCompanyHidden(user, company.name, true)
    assert.equal(await inPool(), 0)
    await setCompanyHidden(user, company.name, false)
    assert.equal(await inPool(), 1)

    // Another open advert does not help.
    await createJob(company)
    await job.merge({ status: 'closed' }).save()
    assert.equal(await inPool(), 0)
    await job.merge({ status: 'published' }).save()

    await switchOff(user)
    assert.equal(await inPool(), 0)
  })

  test('only for the team of the advert', async ({ client }) => {
    const { job } = await createHiring()
    const stranger = await createHiring()
    const url = `/employer/jobs/${job.id}/shortlist`
    const other = await client.get(url).loginAs(stranger.owner)
    other.assertStatus(404)
    const candidate = await client.get(url).loginAs(await createUser())
    candidate.assertStatus(403)
  })
})

test.group('Invitations from the talent pool', (group) => {
  setup(group)

  test('a yes opens one application with the copy of the profile', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { company, owner, job, user, publicId, request, answer } = await createInvited(client)
    mails.assertQueued(ContactRequestNotification, (sent) => {
      sent.message.assertSubject(`${company.name} invites you to apply: ${job.title}`)
      return sent.message.hasTo(user.email) && !JSON.stringify(sent.message).includes(message)
    })
    const [waiting] = await companySees(client, owner)
    assert.include(waiting, { kind: 'apply', status: 'pending', applicationId: null, shared: null })
    assert.lengthOf(await Application.all(), 0)

    const page = await client.get(`/contact-requests/${request.id}`).withInertia().loginAs(user)
    assert.isNull((page.inertiaProps as any).invitation.applied)

    const accepted = await answer({ coverLetter: 'Gladly.', preferences: { hoursPerWeek: 32 } })
    const [application, ...others] = await Application.query().preload('history')
    assert.lengthOf(others, 0)
    accepted.assertHeader('location', `/applications/${application.id}`)
    assert.containsSubset(application.$attributes, {
      jobId: job.id,
      candidateId: user.id,
      candidateName: 'Casey Secretname',
      candidateEmail: user.email,
      candidateHeadline: 'Backend developer',
      // Not ticked.
      candidatePhone: null,
      cvPath: null,
      coverLetter: 'Gladly.',
      status: 'new',
    })
    assert.equal(application.preferences?.hoursPerWeek, 32)
    assert.equal(application.profileSnapshot?.experiences[0].company, 'Secretfirm BV')
    assert.lengthOf(application.history, 1)
    mails.assertQueued(NewApplicationNotification, (sent) => sent.message.hasTo(owner.email))
    mails.assertQueued(ApplicationReceivedNotification, (sent) => sent.message.hasTo(user.email))
    mails.assertNotQueued(ContactAcceptedNotification)

    const [row] = await companySees(client, owner)
    assert.include(row, { status: 'accepted', applicationId: application.id })
    assert.deepEqual(row.shared, {
      name: 'Casey Secretname',
      email: user.email,
      phone: null,
      cv: null,
    })
    const detail = await client
      .get(`/employer/applications/${application.id}`)
      .withInertia()
      .loginAs(owner)
    assert.include((detail.inertiaProps as any).invitation, { kind: 'apply' })

    // Now they are one person on the shortlist.
    const { rows } = await shortlist(client, owner, job)
    assert.deepEqual(
      rows.map((other) => other.type),
      ['applicant']
    )

    // A second yes changes nothing.
    await answer()
    assert.lengthOf(await Application.all(), 1)

    const log = await AuditLog.query().where('company_id', company.id)
    assert.deepEqual(
      log.map((entry) => entry.action),
      ['talent.invite']
    )
    assert.deepEqual(log[0].meta, { profile: publicId })
  })

  test('the phone and the CV only when ticked, and both go with the account', async ({
    client,
    assert,
  }) => {
    const { user, answer } = await createInvited(client)
    await client
      .post('/profile/cv')
      .file('cv', 'tests/fixtures/cv.pdf')
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    await answer({ phone: true, cv: true })
    const application = await Application.firstOrFail()
    assert.equal(application.candidatePhone, '+31 6 1234 5678')
    assert.isTrue(await cvExists(application.cvPath!))

    const { cvPath } = application
    await post(client, user, '/account/delete', { password: 'secret-password' })
    await application.refresh()
    assert.isNotNull(application.anonymisedAt)
    assert.isNull(application.candidateEmail)
    assert.isFalse(await cvExists(cvPath!))
    assert.lengthOf(await ContactRequest.all(), 0)
  })

  test('a no makes no application and says only "not interested"', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { company, owner, job, publicId, request, answer } = await createInvited(client)
    const [before] = await companySees(client, owner)
    await answer({}, 'decline')
    assert.lengthOf(await Application.all(), 0)
    const [row] = await companySees(client, owner)
    assert.deepEqual(row, { ...before, status: 'declined' })
    mails.assertNotQueued(NewApplicationNotification)
    mails.assertNotQueued(ContactAcceptedNotification)

    // It holds for every advert and every kind of request.
    for (const kind of ['talk', 'apply'] as const) {
      await inviteTo(client, owner, publicId, await createJob(company), kind)
    }
    assert.lengthOf(await ContactRequest.all(), 1)
    await answer()
    await request.refresh()
    assert.equal(request.status, 'declined')
    assert.lengthOf(await Application.all(), 0)
    const { rows } = await shortlist(client, owner, job)
    assert.lengthOf(rows, 1)
  })

  test('required questions are answered first', async ({ client, assert }) => {
    const { job, user, request, answer } = await createInvited(client)
    const question = await ScreeningQuestion.create({
      jobId: job.id,
      prompt: 'Can you work weekends?',
      kind: 'yes_no',
      required: true,
      position: 0,
    })
    const page = await client.get(`/contact-requests/${request.id}`).withInertia().loginAs(user)
    assert.lengthOf((page.inertiaProps as any).invitation.questions, 1)

    const refused = await answer()
    assert.deepEqual(refused.flashMessage('errorsBag'), {
      [`answers.${question.id}`]: 'Please answer this question.',
    })
    await request.refresh()
    assert.equal(request.status, 'pending')
    assert.isNull(request.sharedEmail)
    assert.lengthOf(await Application.all(), 0)

    await answer({ answers: { [`q${question.id}`]: 'no' } })
    assert.lengthOf(await Application.all(), 1)
    const stored = await ApplicationAnswer.firstOrFail()
    assert.equal(stored.answer, 'no')
  })

  test('nothing happens with a closed advert, a late yes or after switching off', async ({
    client,
    assert,
  }) => {
    const { company, job, user, request, answer } = await createInvited(client)
    const refused = async () => {
      await answer()
      await request.refresh()
      assert.isNull(request.sharedEmail)
      assert.lengthOf(await Application.all(), 0)
    }
    await job.merge({ status: 'closed' }).save()
    await refused()
    await job.merge({ status: 'published' }).save()
    await company.merge({ suspendedAt: DateTime.now() }).save()
    await refused()
    await company.merge({ suspendedAt: null }).save()
    await request.merge({ expiresAt: DateTime.now().minus({ minutes: 1 }) }).save()
    await refused()
    await request.merge({ expiresAt: DateTime.now().plus({ days: 1 }) }).save()
    await switchOff(user)
    await refused()
    assert.equal(request.status, 'ended')
  })

  test('a company they hide from cannot invite', async ({ client, assert }) => {
    const { company, owner, job } = await createHiring()
    const { user, publicId } = await createTalent()
    await setCompanyHidden(user, company.name, true)
    const response = await inviteTo(client, owner, publicId, job)
    response.assertStatus(404)
    assert.lengthOf(await ContactRequest.all(), 0)
  })

  test('the shortlist leads to an invitation to its advert', async ({ client, assert }) => {
    const { company, owner, job } = await createHiring()
    await createJob(company)
    const { publicId } = await createTalent()
    const stranger = await createHiring()
    const page = async (id: number) => {
      const response = await client
        .get(`/employer/talent/${publicId}?job=${id}`)
        .withInertia()
        .loginAs(owner)
      return (response.inertiaProps as any).invitingTo
    }
    assert.equal(await page(job.id), job.id)
    assert.isNull(await page(stranger.job.id))
  })

  test('a request to talk still makes no application', async ({ client, assert }) => {
    const { request, answer } = await createInvited(client, 'talk')
    await answer({ coverLetter: 'Gladly.' })
    await request.refresh()
    assert.equal(request.status, 'accepted')
    assert.isNull(request.applicationId)
    assert.lengthOf(await Application.all(), 0)
  })
})

test.group('Invitations to somebody who applied already', (group) => {
  setup(group)

  async function appliedAndInvited(client: ApiClient, kind: RequestKind = 'apply') {
    const set = await createInvited(client, kind)
    const application = await createApplication(set.job, set.user)
    return { ...set, application }
  }

  test('inviting does not tell the company', async ({ client, assert }) => {
    const { owner, job } = await createHiring()
    const applied = await createTalent()
    const stranger = await createTalent()
    await createApplication(job, applied.user)

    const answers = []
    for (const { publicId } of [applied, stranger]) {
      const profile = await client
        .get(`/employer/talent/${publicId}?job=${job.id}`)
        .withInertia()
        .loginAs(owner)
      const response = await inviteTo(client, owner, publicId, job)
      const { candidate, ...rest } = profile.inertiaProps as any
      answers.push({
        rest,
        candidate: { ...candidate, id: null },
        status: response.status(),
        location: response.header('location'),
        flash: response.flashMessages(),
      })
    }
    assert.deepEqual(answers[0], answers[1])
    const seen = await companySees(client, owner)
    const rows = seen.map(({ id, createdAt, profile, ...row }) => row)
    assert.lengthOf(rows, 2)
    assert.deepEqual(rows[0], rows[1])
  })

  test('a yes joins the two and makes no second application', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { owner, job, user, request, application, answer } = await appliedAndInvited(client)
    // Not asked again of somebody who sent an application.
    await ScreeningQuestion.create({
      jobId: job.id,
      prompt: 'Can you work weekends?',
      kind: 'yes_no',
      required: true,
      position: 0,
    })
    const page = await client.get(`/contact-requests/${request.id}`).withInertia().loginAs(user)
    assert.include((page.inertiaProps as any).invitation.applied, { id: application.id })

    const { updatedAt } = await Application.findOrFail(application.id)
    await answer({ phone: true, cv: true, coverLetter: 'Another one' })
    const [kept, ...others] = await Application.all()
    assert.lengthOf(others, 0)
    assert.equal(kept.coverLetter, application.coverLetter)
    assert.isNull(kept.candidatePhone)
    assert.deepEqual(kept.updatedAt, updatedAt)
    const [row] = await companySees(client, owner)
    assert.include(row, { status: 'accepted', applicationId: application.id })
    assert.isNull(row.shared.phone)
    mails.assertQueued(ContactAcceptedNotification, (sent) => sent.message.hasTo(owner.email))
    mails.assertNotQueued(NewApplicationNotification)
    const { counts } = await shortlist(client, owner, job)
    assert.deepEqual(counts, { applicants: 1, pool: 0 })
  })

  test('a no leaves the application alone and the two apart', async ({ client, assert }) => {
    const { owner, job, application, answer } = await appliedAndInvited(client)
    await answer({}, 'decline')
    await application.refresh()
    assert.equal(application.status, 'new')
    const [row] = await companySees(client, owner)
    assert.include(row, { status: 'declined', applicationId: null, shared: null })
    const { counts } = await shortlist(client, owner, job)
    assert.deepEqual(counts, { applicants: 1, pool: 1 })
    const detail = await client
      .get(`/employer/applications/${application.id}`)
      .withInertia()
      .loginAs(owner)
    assert.isNull((detail.inertiaProps as any).invitation)
  })

  test('a withdrawn application stays withdrawn', async ({ client, assert }) => {
    fakeLlm()
    const { application, answer } = await appliedAndInvited(client, 'interview')
    await application.merge({ status: 'withdrawn' }).save()
    const response = await answer()
    response.assertHeader('location', `/applications/${application.id}`)
    await application.refresh()
    assert.equal(application.status, 'withdrawn')
    assert.lengthOf(await Interview.all(), 0)
    assert.lengthOf(await Application.all(), 1)
  })

  test('the database keeps the link back until there is a yes', async ({ client, assert }) => {
    const { request, application } = await appliedAndInvited(client)
    await assert.rejects(
      () =>
        db.transaction((trx) =>
          trx
            .from('contact_requests')
            .where('id', request.id)
            .update({ application_id: application.id })
        ),
      /contact_requests_application_check/
    )
  })
})

test.group('Invitations to the interview', (group) => {
  setup(group)

  test('a yes leads straight to it', async ({ client, assert }) => {
    fakeLlm()
    const { owner, answer } = await createInvited(client, 'interview')
    const response = await answer()
    const interview = await Interview.query().preload('application').firstOrFail()
    response.assertHeader('location', `/interviews/${interview.id}`)
    assert.include(interview.$attributes, { status: 'invited', invitedById: owner.id })
    assert.equal(interview.application.status, 'new')
  })

  test('only for an advert that has one', async ({ client, assert }) => {
    const llm = fakeLlm()
    const { owner, job } = await createHiring()
    const { publicId } = await createTalent()
    const offered = async () => {
      const page = await client.get(`/employer/talent/${publicId}`).withInertia().loginAs(owner)
      return (page.inertiaProps as any).adverts[0].interview
    }
    const refused = async () => {
      assert.isFalse(await offered())
      await inviteTo(client, owner, publicId, job, 'interview')
      assert.lengthOf(await ContactRequest.all(), 0)
    }
    await refused()
    const guide = await createGuide(job, { enabled: false })
    await refused()
    await guide.merge({ enabled: true }).save()
    llm.restore()
    fakeLlm({ available: false })
    await refused()
    fakeLlm()
    assert.isTrue(await offered())
    await inviteTo(client, owner, publicId, job, 'interview')
    assert.lengthOf(await ContactRequest.all(), 1)
  })

  test('the application stands when the interview was switched off', async ({ client, assert }) => {
    fakeLlm()
    const { job, answer } = await createInvited(client, 'interview')
    await InterviewGuide.query().where('job_id', job.id).update({ enabled: false })
    const response = await answer()
    const application = await Application.firstOrFail()
    response.assertHeader('location', `/applications/${application.id}`)
    assert.lengthOf(await Interview.all(), 0)
  })

  test('an advert that invites everyone does it here too', async ({ client, assert }) => {
    fakeLlm()
    const { job, answer } = await createInvited(client)
    await createGuide(job, { inviteEveryone: true })
    await answer()
    assert.lengthOf(await Interview.all(), 1)
  })
})

/**
 * Requests at once need connections of their own, so these tests commit and
 * clean up after themselves.
 */
test.group('Invitations: at the same time', (group) => {
  const companies: Company[] = []
  const users: User[] = []
  group.each.setup(() => {
    mail.fake()
    return async () => {
      mail.restore()
      for (const company of companies.splice(0)) await company.delete()
      for (const user of users.splice(0)) await user.delete()
    }
  })

  test('two of the team invite, once', async ({ client, assert }) => {
    const { company, owner, job } = await createHiring()
    const { user, publicId } = await createTalent()
    const colleague = await addMember(company)
    companies.push(company)
    users.push(owner, colleague, user)
    await Promise.all(
      [owner, colleague, owner, colleague].map((member, index) =>
        inviteTo(client, member, publicId, job, index % 2 ? 'talk' : 'apply')
      )
    )
    assert.lengthOf(await ContactRequest.query().where('candidate_id', user.id), 1)
  })

  test('a double click and the form of the advert make one application', async ({
    client,
    assert,
  }) => {
    const { company, owner, job, user, request, answer } = await createInvited(client)
    companies.push(company)
    users.push(owner, user)
    const responses = await Promise.all([
      answer(),
      answer(),
      client
        .post(`${job.path}/apply`)
        .file('cv', 'tests/fixtures/cv.pdf')
        .withCsrfToken()
        .loginAs(user)
        .redirects(0),
    ])
    for (const response of responses) response.assertStatus(302)
    const applications = await Application.query().where('job_id', job.id)
    assert.lengthOf(applications, 1)
    await request.refresh()
    assert.equal(request.status, 'accepted')
    assert.equal(request.applicationId, applications[0].id)
  })
})
