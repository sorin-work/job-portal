import { test } from '@japa/runner'
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { ApiClient } from '@japa/api-client'
import Application from '#models/application'
import AuditLog from '#models/audit_log'
import CandidateProfile from '#models/candidate_profile'
import Company from '#models/company'
import CompanyInvitation from '#models/company_invitation'
import CompanyMember from '#models/company_member'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import Job from '#models/job'
import JobReport from '#models/job_report'
import TalentProfile from '#models/talent_profile'
import User from '#models/user'
import AdvertEndingNotification from '#mails/advert_ending_notification'
import ApplicationWithdrawnNotification from '#mails/application_withdrawn_notification'
import CompanyInvitationNotification from '#mails/company_invitation_notification'
import ContactAcceptedNotification from '#mails/contact_accepted_notification'
import InterviewUpdateNotification from '#mails/interview_update_notification'
import ModerationNotification from '#mails/moderation_notification'
import NewApplicationNotification from '#mails/new_application_notification'
import { deleteAccount } from '#services/account_deletion'
import { mailAddressesOf, peopleOf } from '#services/company_people'
import { cvUrl } from '#services/cv_links'
import { createHouseCompany, saveHouseMail } from '#services/house_service'
import { storageRoot } from '#services/cv_storage'
import { remindEndingJobs } from '#services/expiry_service'
import { askForPerson } from '#services/interview_service'
import { addSkill } from '#services/profile_service'
import { switchOn } from '#services/talent_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  fakeLlm,
} from '#tests/helpers'

const advert = {
  title: 'Warehouse Planner',
  description: 'Plan the shifts of sixty people in a warehouse near the port.',
  remotePolicy: 'onsite',
  employmentType: 'full_time',
  seniority: 'mid',
}

async function setup() {
  const admin = await createUser({ role: 'admin', fullName: 'Alex Admin' })
  const house = await createHouseCompany({ name: 'Our Board' })
  return { admin, house: house! }
}

/** Another company with an advert and an applicant. */
async function another() {
  const { company, owner } = await createCompany({ name: 'Elsewhere' })
  const job = await createJob(company)
  return { company, owner, job, application: await createApplication(job) }
}

/** A CV where the app keeps them; answers its key. */
async function storeCvFile() {
  const key = `cvs/${randomUUID()}.pdf`
  await mkdir(join(storageRoot(), 'cvs'), { recursive: true })
  await copyFile(app.makePath('tests/fixtures', 'cv.pdf'), join(storageRoot(), key))
  return key
}

const page = async (client: ApiClient, url: string, user?: User) => {
  const request = client.get(url).withInertia()
  if (user) request.loginAs(user)
  const response = await request
  response.assertStatus(200)
  return response.inertiaProps as any
}

test.group('Setting up the house company', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('an admin sets it up once and lands in the employer area', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    assert.isNull(await page(client, '/admin/house', admin).then((props) => props.company))

    const response = await client
      .post('/admin/house')
      .form({ name: 'Our Board', website: 'https://board.example', about: 'We run this.' })
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    response.assertHeader('location', '/employer')
    const house = await Company.findByOrFail('is_house', true)
    assert.equal(house.name, 'Our Board')
    assert.equal(house.slug, 'our-board')

    await client
      .post('/admin/house')
      .form({ name: 'A second one' })
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    assert.lengthOf(await Company.query().where('is_house', true), 1)
    assert.isNull(await Company.findBy('name', 'A second one'))
    assert.lengthOf(await AuditLog.query().where('action', 'admin.house_create'), 1)
  })

  test('the database takes no second one and no suspended one', async ({ assert }) => {
    const { house } = await setup()
    // Each in a transaction of its own: a failed statement ends it.
    await assert.rejects(
      () =>
        db.transaction((trx) =>
          Company.create({ name: 'Two', slug: 'two', isHouse: true }, { client: trx })
        ),
      /companies_one_house_idx/
    )
    await assert.rejects(
      () =>
        db.transaction((trx) =>
          trx.from('companies').where('id', house.id).update({ suspended_at: new Date() })
        ),
      /companies_house_not_suspended/
    )
    // Ordinary companies are not counted.
    await createCompany()
    await createCompany()
  })

  test('nobody else sees the page or can set it up', async ({ client, assert }) => {
    const { owner } = await createCompany()
    for (const user of [owner, await createUser()]) {
      const shown = await client.get('/admin/house').loginAs(user)
      shown.assertStatus(404)
      const made = await client
        .post('/admin/house')
        .form({ name: 'Mine' })
        .withCsrfToken()
        .loginAs(user)
      made.assertStatus(404)
      const muted = await client.put('/admin/house/mail').withCsrfToken().loginAs(user)
      muted.assertStatus(404)
    }
    assert.isNull(await Company.findBy('is_house', true))
  })

  test('before it exists the employer area sends an admin to the set-up and does nothing', async ({
    client,
    assert,
  }) => {
    const admin = await createUser({ role: 'admin' })
    // A script is told no instead of being sent to a page.
    const script = await client
      .post('/employer/jobs/preview')
      .header('accept', 'application/json')
      .json({ description: 'x' })
      .withCsrfToken()
      .loginAs(admin)
    script.assertStatus(403)
    for (const url of ['/employer', '/employer/jobs/new', '/employer/talent']) {
      const response = await client.get(url).loginAs(admin).redirects(0)
      response.assertStatus(302)
      response.assertHeader('location', '/admin/house')
    }
    await client.post('/employer/jobs').form(advert).withCsrfToken().loginAs(admin).redirects(0)
    assert.lengthOf(await Job.all(), 0)
  })
})

test.group('Hiring for the house company', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('an admin posts an advert for a client, and visitors see whose it is', async ({
    client,
    assert,
  }) => {
    const { admin, house } = await setup()
    await client
      .post('/employer/jobs')
      .form({ ...advert, client: 'for a logistics company in Rotterdam' })
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    const job = await Job.findByOrFail('title', advert.title)
    assert.equal(job.companyId, house.id)
    assert.equal(job.createdById, admin.id)
    assert.equal(job.client, 'a logistics company in Rotterdam')

    // A draft is for the people of the company.
    const stranger = await client.get(job.path)
    stranger.assertStatus(404)
    assert.equal(await page(client, job.path, admin).then((props) => props.job.status), 'draft')

    await client.post(`/employer/jobs/${job.id}/publish`).withCsrfToken().loginAs(admin)
    const [card] = await page(client, '/jobs').then((props) => props.jobs)
    assert.equal(card.company.name, 'Our Board')
    assert.isTrue(card.company.isHouse)
    assert.equal(card.client, 'a logistics company in Rotterdam')

    const html = await client.get(job.path)
    assert.include(html.text(), '"hiringOrganization":{"@type":"Organization","name":"Our Board"')
    assert.include(
      html.text(),
      '"disambiguatingDescription":"for a logistics company in Rotterdam"'
    )
    assert.isTrue(await page(client, '/companies/our-board').then((props) => props.company.isHouse))
  })

  test('an ordinary company cannot name a client', async ({ client, assert }) => {
    const { owner } = await createCompany()
    await client
      .post('/employer/jobs')
      .form({ ...advert, client: 'a famous bank' })
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)
    const job = await Job.findByOrFail('title', advert.title)
    assert.isNull(job.client)
    await client
      .put(`/employer/jobs/${job.id}`)
      .form({ ...advert, client: 'a famous bank' })
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)
    await job.refresh()
    assert.isNull(job.client)
    assert.isFalse(
      await page(client, `/employer/jobs/${job.id}/edit`, owner).then((props) => props.isHouse)
    )
  })

  test('editing keeps, changes and removes the client, and a copy has it too', async ({
    client,
    assert,
  }) => {
    const { admin, house } = await setup()
    const job = await createJob(house, { status: 'draft' })
    const save = (form: object) =>
      client.put(`/employer/jobs/${job.id}`).form(form).withCsrfToken().loginAs(admin).redirects(0)

    await save({ ...advert, client: 'a bakery' })
    assert.equal(
      await page(client, `/employer/jobs/${job.id}/edit`, admin).then((props) => props.job.client),
      'a bakery'
    )
    await client
      .post(`/employer/jobs/${job.id}/duplicate`)
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    const copy = await Job.query().whereNot('id', job.id).firstOrFail()
    assert.equal(copy.client, 'a bakery')
    await save(advert)
    await job.refresh()
    assert.isNull(job.client)
  })

  test('an admin moves, notes and rates an applicant, and reads the CV', async ({
    client,
    assert,
  }) => {
    const { admin, house } = await setup()
    const job = await createJob(house)
    const application = await createApplication(job)
    await application.merge({ cvPath: await storeCvFile(), cvName: 'cv.pdf' }).save()

    const shown = await page(client, `/employer/applications/${application.id}`, admin)
    assert.equal(shown.application.name, application.candidateName)
    assert.deepEqual(shown.workingFor, { name: 'Our Board' })

    const post = (path: string, form: object) =>
      client
        .post(`/employer/applications/${application.id}${path}`)
        .form(form)
        .withCsrfToken()
        .loginAs(admin)
        .redirects(0)
    await post('/status', { status: 'interview' })
    await post('/notes', { body: 'Good at planning.' })
    await post('/rating', { score: 4 })
    await application.refresh()
    assert.equal(application.status, 'interview')
    const after = await page(client, `/employer/applications/${application.id}`, admin)
    assert.isTrue(after.application.notes[0].mine)
    assert.equal(after.application.rating.mine, 4)

    const cv = await client.get(cvUrl('application', application.id)).loginAs(admin)
    cv.assertStatus(200)
    cv.assertHeader('content-type', 'application/pdf')
  })

  test('everything of another company stays a 404 for an admin', async ({ client, assert }) => {
    const { admin } = await setup()
    const { company, job, application } = await another()
    await application.merge({ cvPath: await storeCvFile(), cvName: 'cv.pdf' }).save()
    const invitation = await CompanyInvitation.create({
      companyId: company.id,
      email: 'someone@example.com',
      role: 'recruiter',
      tokenHash: 'x'.repeat(64),
      expiresAt: DateTime.now().plus({ days: 1 }),
    })
    const member = await CompanyMember.findByOrFail('company_id', company.id)

    for (const url of [
      `/employer/jobs/${job.id}/edit`,
      `/employer/jobs/${job.id}/applicants`,
      `/employer/jobs/${job.id}/applicants.csv`,
      `/employer/jobs/${job.id}/interview`,
      `/employer/applications/${application.id}`,
      cvUrl('application', application.id),
    ]) {
      const response = await client.get(url).loginAs(admin)
      response.assertStatus(404)
    }
    for (const [method, url] of [
      ['put', `/employer/jobs/${job.id}`],
      ['post', `/employer/jobs/${job.id}/close`],
      ['post', `/employer/jobs/${job.id}/duplicate`],
      ['post', `/employer/applications/${application.id}/status`],
      ['post', `/employer/applications/${application.id}/notes`],
      ['post', `/employer/applications/${application.id}/interview`],
      ['delete', `/employer/company/invitations/${invitation.id}`],
      ['delete', `/employer/company/members/${member.id}`],
    ] as const) {
      const response = await client[method](url)
        .form({ ...advert, status: 'rejected', body: 'x' })
        .withCsrfToken()
        .loginAs(admin)
      response.assertStatus(404)
    }
    await application.refresh()
    assert.equal(application.status, 'new')
    assert.lengthOf(await page(client, '/employer/jobs', admin).then((props) => props.jobs), 0)
  })

  test('an admin with a membership from before works for the house company only', async ({
    client,
    assert,
  }) => {
    const { house } = await setup()
    const { owner, job, application } = await another()
    await owner.merge({ role: 'admin' }).save()

    const response = await client.get(`/employer/applications/${application.id}`).loginAs(owner)
    response.assertStatus(404)
    await job.merge({ status: 'draft' }).save()
    const draft = await client.get(job.path).loginAs(owner)
    draft.assertStatus(404)
    assert.equal(await page(client, '/employer', owner).then((props) => props.company.id), house.id)
  })

  test('an admin works for nobody outside the employer area', async ({ client, assert }) => {
    const { admin, house } = await setup()
    assert.isNull(await page(client, '/admin/house', admin).then((props) => props.workingFor))
    const member = await addMember(house)
    assert.isNull(await page(client, '/employer', member).then((props) => props.workingFor))
  })
})

test.group('Mail about the house company', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('admins and invited people get it, and an admin can turn a kind off', async ({
    client,
    assert,
  }) => {
    const { admin, house } = await setup()
    const second = await createUser({ role: 'admin' })
    const member = await addMember(house)
    const { company, owner } = await createCompany()

    assert.sameMembers(await mailAddressesOf(house.id, 'applications', 'company'), [
      admin.email,
      second.email,
      member.email,
    ])
    assert.deepEqual(await mailAddressesOf(company.id, 'applications', 'company'), [owner.email])

    await client
      .put('/admin/house/mail')
      .form({ topics: ['interviews', 'contacts', 'adverts'] })
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    assert.deepEqual(await page(client, '/admin/house', admin).then((props) => props.mail), [
      'interviews',
      'contacts',
      'adverts',
    ])
    assert.sameMembers(await mailAddressesOf(house.id, 'applications', 'company'), [
      second.email,
      member.email,
    ])
    assert.include(await mailAddressesOf(house.id, 'interviews', 'company'), admin.email)
  })

  test('when every admin turned it off it still goes to all of them', async ({
    client,
    assert,
  }) => {
    const { admin, house } = await setup()
    const second = await createUser({ role: 'admin' })
    await saveHouseMail(second, [])
    // No box ticked arrives as no field at all.
    await client.put('/admin/house/mail').withCsrfToken().loginAs(admin).redirects(0)
    const muted = await db.from('house_mail_mutes').where('user_id', admin.id).select('topic')
    assert.sameMembers(
      muted.map((row) => row.topic),
      ['applications', 'interviews', 'contacts', 'work', 'adverts']
    )
    assert.sameMembers(await mailAddressesOf(house.id, 'applications', 'company'), [
      admin.email,
      second.email,
    ])

    // One colleague who reads it is enough. Moderators write to owners only.
    const member = await addMember(house)
    assert.deepEqual(await mailAddressesOf(house.id, 'applications', 'company'), [member.email])
    assert.sameMembers(
      await mailAddressesOf(house.id, 'adverts', 'company', { needs: 'company.update' }),
      [admin.email, second.email]
    )
  })

  test('applying, withdrawing, a finished interview, a yes and the end of an advert', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const { admin, house } = await setup()
    const job = await createJob(house, { expiresAt: DateTime.now().plus({ days: 2 }) })
    const candidate = await createUser()
    await client
      .post(`${job.path}/apply`)
      .file('cv', app.makePath('tests/fixtures', 'cv.pdf'))
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    mails.assertQueued(NewApplicationNotification, (sent) => sent.message.hasTo(admin.email))

    const application = await Application.findByOrFail('job_id', job.id)
    const interview = await Interview.create({
      applicationId: application.id,
      status: 'invited',
      expiresAt: DateTime.now().plus({ days: 7 }),
    })
    await interview.load('application', (q) => q.preload('job', (j) => j.preload('company')))
    await askForPerson(interview)
    mails.assertQueued(InterviewUpdateNotification, (sent) => sent.message.hasTo(admin.email))

    await client
      .post(`/applications/${application.id}/withdraw`)
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    mails.assertQueued(ApplicationWithdrawnNotification, (sent) => sent.message.hasTo(admin.email))

    assert.equal(await remindEndingJobs(), 1)
    mails.assertQueued(AdvertEndingNotification, (sent) => sent.message.hasTo(admin.email))
  })
})

test.group('People of the house company', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('an admin invites an employer account, who works there without being an admin', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const { admin, house } = await setup()
    const invited = await createUser({ role: 'employer', email: 'temp@example.com' })
    await client
      .post('/employer/company/invitations')
      .form({ email: 'temp@example.com', role: 'recruiter' })
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    let token = ''
    mails.assertQueued(CompanyInvitationNotification, (sent) => {
      const html = sent.message.toJSON().message.html as string
      token = decodeURIComponent(html.match(/\/invitations\/([^"]+)"/)![1])
      return true
    })
    await client.post(`/invitations/${token}`).withCsrfToken().loginAs(invited).redirects(0)

    const application = await createApplication(await createJob(house))
    await page(client, `/employer/applications/${application.id}`, invited)
    const moderation = await client.get('/admin/reports').loginAs(invited)
    moderation.assertStatus(404)
    const settings = await client.get('/admin/house').loginAs(invited)
    settings.assertStatus(404)

    const team = await page(client, '/employer/company', admin)
    assert.isTrue(team.canManage)
    assert.deepEqual(
      team.members.map((m: { email: string; isYou: boolean }) => [m.email, m.isYou]),
      [['temp@example.com', false]]
    )
    const people = await peopleOf(house.id)
    assert.sameMembers(
      people.map((person) => [person.email, person.role].join()),
      [`${admin.email},owner`, 'temp@example.com,recruiter']
    )
  })

  test('another admin is not invited, being there already', async ({ client, assert }) => {
    mail.fake()
    const { admin } = await setup()
    await createUser({ role: 'admin', email: 'second@example.com' })
    await client
      .post('/employer/company/invitations')
      .form({ email: 'second@example.com', role: 'owner' })
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    assert.lengthOf(await CompanyInvitation.all(), 0)
  })

  test('an admin cannot leave, and the last invited owner can without an end to anything', async ({
    client,
    assert,
  }) => {
    const { admin, house } = await setup()
    const job = await createJob(house)
    const owner = await addMember(house, 'owner')
    await addMember(house)

    await client.post('/employer/company/leave').withCsrfToken().loginAs(admin).redirects(0)
    assert.lengthOf(await house.related('members').query(), 2)
    assert.lengthOf(await AuditLog.query().where('action', 'member.leave'), 0)

    await client.post('/employer/company/leave').withCsrfToken().loginAs(owner).redirects(0)
    assert.lengthOf(await house.related('members').query(), 1)
    await job.refresh()
    assert.equal(job.status, 'published')
    await page(client, `/employer/jobs/${job.id}/edit`, admin)
  })

  test('the only invited owner can be made a member', async ({ client, assert }) => {
    const { admin, house } = await setup()
    const owner = await addMember(house, 'owner')
    const membership = await CompanyMember.findByOrFail('user_id', owner.id)
    await client
      .put(`/employer/company/members/${membership.id}/role`)
      .form({ role: 'recruiter' })
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    await membership.refresh()
    assert.equal(membership.role, 'recruiter')
  })

  test('its adverts stay open when the last invited person deletes the account', async ({
    assert,
  }) => {
    const { house } = await setup()
    const job = await createJob(house)
    const owner = await addMember(house, 'owner')
    await deleteAccount(owner)
    await job.refresh()
    assert.equal(job.status, 'published')
  })

  test('the company stays when an admin account goes, and the next admin goes on', async ({
    client,
    assert,
  }) => {
    const { admin, house } = await setup()
    const next = await createUser({ role: 'admin' })
    await saveHouseMail(admin, [])
    const job = await createJob(house)
    await job.merge({ createdById: admin.id }).save()
    // The app does not delete admins; whoever runs it does so by hand.
    await User.query().where('id', admin.id).delete()

    await house.refresh()
    await page(client, `/employer/jobs/${job.id}/edit`, next)
    assert.deepEqual(await mailAddressesOf(house.id, 'applications', 'company'), [next.email])
    assert.lengthOf(await db.from('house_mail_mutes'), 0)
  })
})

test.group('Moderating the house company', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('it cannot be suspended', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { admin, house } = await setup()
    const response = await client
      .post(`/admin/companies/${house.id}/suspend`)
      .form({ reason: 'Just because' })
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    response.assertStatus(302)
    await house.refresh()
    assert.isFalse(house.isSuspended)
    mails.assertNoneQueued()
    assert.lengthOf(await AuditLog.query().where('action', 'admin.company_suspend'), 0)
    await addMember(house)
    const { companies } = await page(client, '/admin/companies', admin)
    assert.isTrue(companies[0].isHouse)
    assert.equal(companies[0].members, 1)
  })

  test('a report about its advert arrives, and the admin is told whose advert it is', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const { admin, house } = await setup()
    const second = await createUser({ role: 'admin' })
    const job = await createJob(house)
    await job.merge({ createdById: admin.id }).save()
    await client
      .post(`${job.path}/report`)
      .form({ reason: 'misleading' })
      .withCsrfToken()
      .loginAs(await createUser())
      .redirects(0)

    const mine = await page(client, '/admin/reports', admin)
    assert.isTrue(mine.groups[0].job.company.isHouse)
    assert.isTrue(mine.groups[0].job.byYou)
    const theirs = await page(client, '/admin/reports', second)
    assert.isFalse(theirs.groups[0].job.byYou)
    assert.equal(theirs.openReports, 1)

    await client
      .post(`/admin/jobs/${job.id}/hide`)
      .form({ reason: 'The hours are wrong.' })
      .withCsrfToken()
      .loginAs(second)
      .redirects(0)
    const entry = await AuditLog.findByOrFail('action', 'admin.job_hide')
    assert.isTrue(entry.meta.ownAdvert)
    mails.assertQueued(ModerationNotification, (sent) => {
      const { message } = sent.message.toJSON()
      const everybody = JSON.stringify([message.to, message.bcc])
      return everybody.includes(admin.email) && everybody.includes(second.email)
    })
  })

  test('dismissed reports show in its own activity, unlike those of other companies', async ({
    client,
    assert,
  }) => {
    const { admin, house } = await setup()
    const own = await createJob(house)
    const { job: other } = await another()
    for (const job of [own, other]) {
      const reporter = await createUser()
      await JobReport.create({
        jobId: job.id,
        reporterId: reporter.id,
        reason: 'scam',
        status: 'open',
      })
      await client
        .post(`/admin/reports/${job.id}/dismiss`)
        .withCsrfToken()
        .loginAs(admin)
        .redirects(0)
    }
    const entries = await AuditLog.query().where('action', 'admin.reports_dismiss').orderBy('id')
    assert.deepEqual(
      entries.map((entry) => [entry.companyId, entry.meta.ownAdvert ?? false]),
      [
        [house.id, true],
        [null, false],
      ]
    )
  })

  test('its own people do not report its adverts', async ({ client, assert }) => {
    const { admin, house } = await setup()
    const job = await createJob(house)
    for (const user of [admin, await addMember(house)]) {
      await client
        .post(`${job.path}/report`)
        .form({ reason: 'scam' })
        .withCsrfToken()
        .loginAs(user)
        .redirects(0)
    }
    assert.lengthOf(await JobReport.all(), 0)
  })

  test('the audit log tells what an admin did as admin from hiring', async ({ client, assert }) => {
    mail.fake()
    const { admin, house } = await setup()
    const job = await createJob(house, { status: 'draft' })
    const { owner, job: theirs } = await another()
    await client.post(`/employer/jobs/${job.id}/publish`).withCsrfToken().loginAs(admin)
    await client
      .post(`/admin/jobs/${job.id}/hide`)
      .form({ reason: 'Testing' })
      .withCsrfToken()
      .loginAs(admin)
    await client.post(`/employer/jobs/${theirs.id}/close`).withCsrfToken().loginAs(owner)

    const actions = async (query: string) => {
      const { entries } = await page(client, `/admin/audit${query}`, admin)
      return entries.map((entry: any) => [entry.action, entry.hat])
    }
    assert.deepEqual(await actions('?hat=hiring'), [['job.publish', 'hiring']])
    assert.deepEqual(await actions('?hat=moderation'), [['admin.job_hide', 'moderation']])
    assert.lengthOf(await actions('?hat=nonsense'), 3)
    assert.deepInclude(await actions(''), ['job.close', null])
  })
})

test.group('Other features for the house company', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('the talent pool: searching, asking and hearing the yes', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { admin, house } = await setup()
    assert.isFalse(await page(client, '/employer/talent', admin).then((props) => props.allowed))
    const job = await createJob(house)

    const talent = await createUser({ fullName: 'Casey Secretname' })
    await CandidateProfile.create({ userId: talent.id, headline: 'Planner' })
    await addSkill(talent.id, { name: 'Planning', years: 3, level: 3 })
    await switchOn(talent)
    const { publicId } = await TalentProfile.findOrFail(talent.id)

    const found = await page(client, '/employer/talent', admin)
    assert.equal(found.meta.total, 1)
    await client
      .post(`/employer/talent/${publicId}/requests`)
      .form({ jobId: job.id, message: 'We have a planning job that may suit you. Shall we talk?' })
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    const { requests } = await page(client, '/contact-requests', talent)
    assert.isTrue(requests[0].company.isHouse)
    await client
      .post(`/contact-requests/${requests[0].id}/accept`)
      .withCsrfToken()
      .loginAs(talent)
      .redirects(0)
    mails.assertQueued(ContactAcceptedNotification, (sent) => sent.message.hasTo(admin.email))
    const answered = await page(client, '/employer/contact-requests', admin)
    assert.equal(answered.requests[0].shared.email, talent.email)
  })

  test('drafting, matching and inviting to an interview', async ({ client, assert }) => {
    fakeLlm().answer('drafting', {
      title: 'Planner',
      description: 'Plan the shifts of sixty people in a warehouse near the port.',
    })
    const { admin, house } = await setup()
    const drafted = await client
      .post('/employer/jobs/draft')
      .json({ notes: 'A planner for the night shift, thirty two hours a week.' })
      .withCsrfToken()
      .loginAs(admin)
    drafted.assertStatus(200)

    const job = await createJob(house)
    const application = await createApplication(job)
    const ranked = await page(client, `/employer/jobs/${job.id}/applicants?sort=match`, admin)
    assert.lengthOf(ranked.applications, 1)

    await InterviewGuide.create({
      jobId: job.id,
      enabled: true,
      inviteEveryone: false,
      topics: [{ title: 'Planning', lookFor: null }],
      minutes: 20,
      maxQuestions: 5,
    })
    await client
      .post(`/employer/applications/${application.id}/interview`)
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    const interview = await Interview.findByOrFail('application_id', application.id)
    assert.equal(interview.invitedById, admin.id)
  })

  test('the applicant reads for whom the job is, and who reads the application', async ({
    client,
    assert,
  }) => {
    const { house } = await setup()
    const job = await createJob(house)
    await job.merge({ client: 'a bakery' }).save()
    const candidate = await createUser()
    const form = await page(client, `${job.path}/apply`, candidate)
    assert.isTrue(form.job.isHouse)
    assert.equal(form.job.client, 'a bakery')
    const application = await createApplication(job, candidate)
    const list = await page(client, '/applications', candidate)
    assert.equal(list.applications[0].job.client, 'a bakery')
    const shown = await page(client, `/applications/${application.id}`, candidate)
    assert.deepInclude(shown.application.job, { company: 'Our Board', client: 'a bakery' })
  })
})
