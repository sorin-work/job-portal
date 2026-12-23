import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { ApiClient } from '@japa/api-client'
import type Application from '#models/application'
import ApplicationNote from '#models/application_note'
import ApplicationRating from '#models/application_rating'
import AuditLog from '#models/audit_log'
import CandidateProfile from '#models/candidate_profile'
import type Company from '#models/company'
import CompanyInvitation from '#models/company_invitation'
import CompanyMember, { type MemberRole } from '#models/company_member'
import ContactRequest from '#models/contact_request'
import Interview from '#models/interview'
import InterviewKit from '#models/interview_kit'
import InterviewScorecard from '#models/interview_scorecard'
import type Job from '#models/job'
import LookAgainRequest from '#models/look_again_request'
import Talk from '#models/talk'
import TalentProfile from '#models/talent_profile'
import User from '#models/user'
import TimesheetsWaitingNotification from '#mails/timesheets_waiting_notification'
import { calendarDate } from '#domain/availability'
import { EMPLOYER_ROUTES } from '#domain/employer_routes'
import { TEAM_RIGHTS, roleMay } from '#domain/team_rights'
import { addDays, mondayOf } from '#domain/weeks'
import { askTeam } from '#services/advert_question_service'
import { deleteAccount, DeletionRefused } from '#services/account_deletion'
import { mailAddressesOf, seatOf } from '#services/company_people'
import { cvUrl } from '#services/cv_links'
import { storageRoot } from '#services/cv_storage'
import { tellCompany } from '#services/company_news'
import { startEngagement } from '#services/engagement_service'
import { beginForm, sendForm } from '#services/interview_form_service'
import { countUnread, itemsOf } from '#services/notification_service'
import { saveDraft } from '#services/offer_service'
import { addSkill } from '#services/profile_service'
import { announceWaitingWeeks, saveWeek } from '#services/timesheet_service'
import { offerTalk, pickTime, releaseAbsentPeople } from '#services/talk_service'
import { switchOn } from '#services/talent_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  drainJobs,
  removeCommitted,
} from '#tests/helpers'

const TODAY = calendarDate()
const LAST_WEEK = addDays(mondayOf(TODAY), -7)

async function memberOf(user: User) {
  return CompanyMember.findByOrFail('user_id', user.id)
}
async function giveAdvert(user: User, job: Job) {
  const { id } = await memberOf(user)
  await db.table('company_member_adverts').insert({ member_id: id, job_id: job.id })
}
async function giveApplicant(user: User, application: Application) {
  const { id } = await memberOf(user)
  await db
    .table('company_member_applicants')
    .insert({ member_id: id, application_id: application.id })
}

const hour = (days: number, hours = 0) =>
  DateTime.utc().startOf('hour').plus({ days, hours }).toJSDate()

const talkWith = (application: Application, people: User[], times = [hour(3)]) =>
  offerTalk(application.id, {
    placeKind: 'link',
    place: 'https://meet.example/room',
    message: 'About the team',
    times,
    minutes: 60,
    zone: 'Europe/Berlin',
    people: people.map((person) => person.id),
  })

/** What somebody says about an applicant after a talk, sent. */
async function sendsForm(application: Application, author: User, reason: string) {
  await InterviewKit.updateOrCreate(
    { jobId: application.jobId },
    { topics: [{ title: 'APIs', lookFor: null, questions: [] }] }
  )
  await beginForm(application.id, author)
  await sendForm(application.id, author, formWith(reason))
}
const formWith = (reason: string) => ({
  base: 0,
  version: 1,
  tab: 'tab-of-a-test',
  content: {
    answers: [{ level: 'clear' as const, note: `${reason}, in a note` }],
    recommendation: 'yes' as const,
    reason,
  },
})

/** A written interview that a model has judged, and a request to look at it again. */
async function judged(application: Application, name: string) {
  const at = DateTime.now().minus({ hours: 2 })
  const interview = await Interview.create({
    applicationId: application.id,
    status: 'finished',
    endReason: 'complete',
    termsVersion: 5,
    guide: {
      introduction: null,
      topics: [{ title: 'APIs', lookFor: null }],
      minutes: 30,
      maxQuestions: 5,
    },
    expiresAt: at,
    startedAt: at,
    finishedAt: at,
  })
  await InterviewScorecard.create({
    interviewId: interview.id,
    topics: [{ title: 'APIs', score: 4, gap: null, reason: `Model on ${name}`, quotes: [] }],
    interviewFinishedAt: at,
    scoredAt: at,
    model: 'some-model',
    tries: 0,
  })
  await LookAgainRequest.create({
    interviewId: interview.id,
    reason: `Reason of ${name}`,
    askedAt: at,
    dueAt: at.plus({ days: 14 }),
    aboutScoredAt: at,
    scoresBefore: [4],
    judgedBy: [],
  })
}

/** An applicant with everything an applicant can have. */
async function fullApplicant(job: Job, owner: User, name: string) {
  const candidate = await createUser({ fullName: name })
  const application = await createApplication(job, candidate, 'interview')
  await application
    .merge({
      candidatePhone: '+49 30 555',
      candidateHeadline: `${name}, headline`,
      preferences: {
        availableFrom: '2027-02-01',
        hoursPerWeek: 32,
        minPay: { amount: 71234, currency: 'EUR', period: 'year' },
        employmentTypes: [],
        remotePolicies: [],
        timeZone: 'Europe/Berlin',
        workPermits: [],
      } as unknown as Application['preferences'],
    })
    .save()
  const note = await ApplicationNote.create({
    applicationId: application.id,
    authorId: owner.id,
    body: `Note about ${name}`,
  })
  await ApplicationRating.create({ applicationId: application.id, userId: owner.id, score: 2 })
  await sendsForm(application, owner, `Form about ${name}`)
  await judged(application, name)
  const talk = await talkWith(application, [owner])
  const offer = await saveDraft(application, owner, {
    terms: {
      role: `Role for ${name}`,
      kind: 'employee',
      pay: { cents: 6_000_000, currency: 'EUR', period: 'year' },
      hoursPerWeek: 40,
      startDate: addDays(TODAY, 30),
      endDate: null,
      validUntil: addDays(TODAY, 7),
    },
    body: 'We offer you the role.',
  })
  await AuditLog.create({
    companyId: job.companyId,
    actorId: owner.id,
    actorEmail: owner.email,
    actorRole: 'employer',
    action: 'application.note',
    subjectType: 'application',
    subjectId: application.id,
    meta: { job: job.id },
  })
  return { candidate, application, note, talk, offer }
}

/** Somebody who was hired and has submitted a week. */
async function contractor(job: Job, owner: User, name: string) {
  const user = await createUser({ fullName: name })
  const application = await createApplication(job, user, 'hired')
  const engagement = await startEngagement(application, owner, {
    title: `Work of ${name}`,
    currency: 'EUR',
    rate: 5000,
    weeklyLimitMinutes: 2400,
    startsOn: LAST_WEEK,
    endsOn: null,
  })
  const sheet = await saveWeek(
    engagement.id,
    user,
    LAST_WEEK,
    [{ day: LAST_WEEK, time: '8:00', note: '' }],
    true
  )
  return { user, application, engagement, sheet }
}

/** One of the pool, who was asked about an advert if one is given. */
async function talent(asked?: { job: Job; by: User; status?: ContactRequest['status'] }) {
  const user = await createUser({ fullName: 'Tal Ent' })
  await CandidateProfile.create({ userId: user.id, headline: 'Welder' })
  await addSkill(user.id, { name: 'Welding', years: 4 })
  await switchOn(user)
  const { publicId } = await TalentProfile.findOrFail(user.id)
  if (asked) await ask(user, asked.job, asked.by, asked.status)
  return { user, publicId }
}
const ask = (
  user: User,
  job: Job,
  by: User,
  status: ContactRequest['status'] = 'pending',
  answeredAt: DateTime | null = null
) =>
  ContactRequest.create({
    candidateId: user.id,
    companyId: job.companyId,
    jobId: job.id,
    kind: 'talk',
    requestedById: by.id,
    message: 'Would you like to talk?',
    status,
    answeredAt,
    expiresAt: DateTime.now().plus({ days: 10 }),
  })

/** A company with everybody in it, and one advert that is given to the manager. */
async function staffed() {
  const { company, owner } = await createCompany({ name: 'Harbour' })
  const recruiter = await addMember(company)
  const manager = await addMember(company, 'hiring_manager')
  const interviewer = await addMember(company, 'interviewer')
  const job = await createJob(company, { title: 'Shown advert' })
  await giveAdvert(manager, job)
  const shown = await fullApplicant(job, owner, 'Shown Person')
  await giveApplicant(interviewer, shown.application)
  return { company, owner, recruiter, manager, interviewer, job, shown }
}
type Staffed = Awaited<ReturnType<typeof staffed>>

/** What nobody but owners and recruiters may notice. */
async function hidden({ company, owner, job, recruiter }: Staffed) {
  const other = await createJob(company, { title: 'Hidden advert' })
  const applicant = await fullApplicant(other, owner, 'Hidden Person')
  const second = await fullApplicant(other, recruiter, 'Hidden Second')
  const working = await contractor(other, owner, 'Hidden Contractor')
  const draft = await createJob(company, { title: 'Hidden draft', status: 'draft' })
  await askTeam(other.id, second.candidate, 'Is the Hidden office far away?')
  await db
    .from('jobs')
    .where('id', other.id)
    .update({ first_published_at: DateTime.now().minus({ days: 20 }).toJSDate() })
  await AuditLog.createMany(
    [
      { action: 'job.update', subjectType: 'job', subjectId: other.id },
      { action: 'member.invite', subjectType: 'invitation', subjectId: job.id },
      { action: 'talent.view', subjectType: null, subjectId: null },
      { action: 'project.create', subjectType: 'project', subjectId: job.id },
      { action: 'work.week_approve', subjectType: 'timesheet', subjectId: working.sheet.id },
      { action: 'offer.draft', subjectType: 'offer', subjectId: applicant.offer.id },
    ].map((row) => ({ ...row, companyId: company.id, actorEmail: owner.email, meta: {} }))
  )
  return { job: other, draft, ...applicant, second, working }
}

async function props(client: ApiClient, url: string, user: User) {
  const response = await client.get(url).withInertia().loginAs(user)
  response.assertStatus(200)
  return response.inertiaProps as any
}

const send = (
  client: ApiClient,
  method: 'get' | 'post' | 'put' | 'delete',
  url: string,
  user: User,
  body: object = {}
) => client[method](url).json(body).accept('json').withCsrfToken().loginAs(user).redirects(0)

/** The addresses of the routes a role may use, with these ids in them. */
function addresses(
  role: MemberRole,
  ids: { job: Job; application: Application; talk: Talk; offer: { id: number }; work?: any }
) {
  return Object.entries(EMPLOYER_ROUTES)
    .filter(([, right]) => roleMay(role, right))
    .flatMap(([route]) => {
      const [method, pattern] = route.split(' ')
      const id = {
        jobs: ids.job.id,
        applications: ids.application.id,
        talks: ids.talk.id,
        offers: ids.offer.id,
        work: pattern.includes('/weeks/') ? ids.work?.sheet.id : ids.work?.engagement.id,
      }[pattern.split('/')[2]]
      if (pattern.includes('/:') && !id) return []
      const url = pattern
        .replace(':id', String(id))
        .replace(':action', 'close')
        .replace(':noteId', '1')
        .replace(':slotId', '1')
        .replace(':topic', '1')
        .replace(':interview', '1')
        .replace(':questionId', '1')
        .replace(':answerId', '1')
      return [{ method: method.toLowerCase() as 'get', url, pattern }]
    })
}

/* ------------------------------------------------------------------------ */

test.group('What is hidden looks like what does not exist', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  for (const role of ['hiring_manager', 'interviewer'] as const) {
    test(`${role}: no page, count or file changes when hidden things appear`, async ({
      client,
      assert,
    }) => {
      const world = await staffed()
      const user = role === 'interviewer' ? world.interviewer : world.manager
      const work = await contractor(world.job, world.owner, 'Shown Contractor')
      const pooled = await talent()
      const urls = [
        ...addresses(role, { job: world.job, ...world.shown, work })
          .filter(({ method }) => method === 'get')
          .map(({ url }) => url),
        ...(role === 'hiring_manager'
          ? [
              `/employer/talent/${pooled.publicId}`,
              '/employer/work?show=ended',
              '/employer/hiring?period=all',
              '/employer/activity?page=2',
            ]
          : ['/employer?page=2']),
      ]
      assert.isAbove(urls.length, role === 'interviewer' ? 4 : 20)
      // Links are signed with the time.
      const look = async () => {
        const seen: Record<string, string> = {}
        for (const url of urls) {
          const response = await client.get(url).withInertia().loginAs(user).redirects(0)
          // 404: this applicant has no exercise, for example.
          assert.include([200, 302, 404], response.status(), url)
          seen[url] = response
            .text()
            .replaceAll(/signature=[^"&]*/g, '')
            // How long somebody waits, in parts of a day, grows while the test runs.
            .replaceAll(/\d(\.\d+)?e-\d+|\d\.\d{4,}/g, '0')
        }
        // The download was written down, which the next look would show.
        await AuditLog.query().where('action', 'application.export').delete()
        return seen
      }
      // The first look may leave traces of its own.
      await look()
      const before = await look()
      const secrets = await hidden(world)
      await ask(pooled.user, secrets.job, world.owner, 'pending')
      const after = await look()
      for (const url of urls) {
        assert.equal(after[url], before[url], url)
        assert.notInclude(after[url], 'Hidden', url)
      }

      // The same pages do change for those who see everything.
      const whole = await props(client, '/employer', world.recruiter)
      assert.equal(whole.counts.jobs.published, 2)
      const list = await props(client, '/employer/activity', world.recruiter)
      assert.isAbove(list.entries.length, 5)
    })

    test(`${role}: every address with a hidden id answers like one that never was`, async ({
      client,
      assert,
    }) => {
      const world = await staffed()
      const user = role === 'interviewer' ? world.interviewer : world.manager
      const secret = await hidden(world)
      const real = addresses(role, { ...secret, work: secret.working })
      const never = { id: 999_999, sheet: { id: 999_999 }, engagement: { id: 999_999 } } as any
      const wrong = addresses(role, {
        job: never,
        application: never,
        talk: never,
        offer: never,
        work: never,
      })
      // Something to say for the forms that are checked before the lookup.
      const body = { score: 3, reason: 'Because of the talk' }
      let asked = 0
      for (const [index, { method, url, pattern }] of real.entries()) {
        if (!pattern.includes('/:')) continue
        asked += 1
        const one = await send(client, method, url, user, body)
        const other = await send(client, method, wrong[index].url, user, body)
        assert.equal(one.status(), 404, `${method} ${url}`)
        assert.equal(other.status(), 404, `${method} ${wrong[index].url}`)
        assert.equal(
          one.text().replaceAll(/\d{2,}/g, ''),
          other.text().replaceAll(/\d{2,}/g, ''),
          `${method} ${pattern}`
        )
      }
      assert.isAbove(asked, role === 'interviewer' ? 4 : 30)
      await secret.job.refresh()
      assert.equal(secret.job.status, 'published')
    })

    test(`${role}: what the role does not include is refused before anything is looked up`, async ({
      client,
      assert,
    }) => {
      const world = await staffed()
      const user = role === 'interviewer' ? world.interviewer : world.manager
      for (const [route, right] of Object.entries(EMPLOYER_ROUTES)) {
        if (roleMay(role, right)) continue
        const [method, pattern] = route.split(' ')
        const url = pattern
          .replace('/talent/:id', `/talent/${randomUUID()}`)
          .replace(':action', 'close')
          .replaceAll(/:\w+/g, '7')
        const response = await send(client, method.toLowerCase() as 'get', url, user)
        assert.equal(response.status(), 403, route)
        assert.match(response.body().message, /Your role/, route)
      }
    })
  }

  test('owners and recruiters open every page of the area as before', async ({
    client,
    assert,
  }) => {
    const world = await staffed()
    const work = await contractor(world.job, world.owner, 'Shown Contractor')
    for (const role of ['owner', 'recruiter'] as const) {
      for (const { method, url } of addresses(role, { job: world.job, ...world.shown, work })) {
        if (method !== 'get') continue
        const response = await client.get(url).loginAs(world[role]).redirects(0)
        // 302: a form that has nothing to fill in, such as the trial of an interview.
        assert.include([200, 302, 404], response.status(), `${role} ${url}`)
        assert.notEqual(response.status(), 403, url)
      }
    }
    const billing = await send(client, 'put', '/employer/work/invoices/details', world.recruiter, {
      details: 'x',
    })
    billing.assertStatus(403)
  })
})

test.group('Interviewers', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('see what the conversation needs and nothing else', async ({ client, assert }) => {
    const { interviewer, shown, owner } = await staffed()
    const url = `/employer/applications/${shown.application.id}`
    const mine = await props(client, url, interviewer)
    assert.sameMembers(
      Object.keys(mine).filter(
        (key) =>
          ![
            'user',
            'flash',
            'rights',
            'errors',
            'openReports',
            'companyNotice',
            'workingFor',
            'unread',
          ].includes(key)
      ),
      ['application', 'job', 'jobId', 'talk', 'interviewForms']
    )
    // Of what others wrote only that there is something.
    assert.deepEqual(mine.interviewForms, {
      own: 'none',
      reads: false,
      mayRead: false,
      sent: 1,
      block: null,
    })
    assert.equal(mine.application.name, 'Shown Person')
    assert.equal(mine.application.coverLetter, 'Hello, I would like this job.')
    assert.equal(mine.application.hoursPerWeek, 32)
    const text = JSON.stringify(mine)
    for (const secret of [
      '71234',
      '+49 30 555',
      shown.candidate.email,
      'Note about',
      'Form about',
      'Model on',
      'Reason of',
      'Role for',
      owner.fullName,
      '"average"',
    ]) {
      assert.notInclude(text, secret)
    }

    // The team page of the talk leads to their page.
    const talk = await client.get(`${url}/talk`).loginAs(interviewer).redirects(0)
    talk.assertStatus(302)
    talk.assertHeader('location', url)
  })

  test('write notes and ratings of their own, which the others read', async ({
    client,
    assert,
  }) => {
    const { interviewer, shown, recruiter } = await staffed()
    const url = `/employer/applications/${shown.application.id}`
    await send(client, 'post', `${url}/notes`, interviewer, { body: 'Clear and friendly' })
    await send(client, 'post', `${url}/rating`, interviewer, { score: 5 })
    const mine = await props(client, url, interviewer)
    assert.deepEqual(
      mine.application.notes.map((note: { body: string }) => note.body),
      ['Clear and friendly']
    )
    assert.equal(mine.application.rating, 5)
    const theirs = await props(client, url, recruiter)
    assert.lengthOf(theirs.application.notes, 2)
    assert.equal(theirs.application.rating.count, 2)

    // They are not told that there is another note either.
    const other = await send(client, 'delete', `${url}/notes/${shown.note.id}`, interviewer)
    other.assertStatus(404)
    const own = await send(
      client,
      'delete',
      `${url}/notes/${mine.application.notes[0].id}`,
      interviewer
    )
    own.assertStatus(302)
    assert.lengthOf(await ApplicationNote.query().where('application_id', shown.application.id), 1)
  })

  test('write a form of their own after the talk and do not read the others', async ({
    client,
    assert,
  }) => {
    const { interviewer, shown, recruiter } = await staffed()
    const url = `/employer/applications/${shown.application.id}`
    // That a model gave scores is for those who can read them.
    const asInterviewer = await props(client, `${url}/form`, interviewer)
    assert.isFalse(asInterviewer.scoresExist)
    const asRecruiter = await props(client, `${url}/form`, recruiter)
    assert.isTrue(asRecruiter.scoresExist)

    const begun = await send(client, 'post', `${url}/form`, interviewer)
    begun.assertStatus(302)
    const sent = await send(client, 'post', `${url}/form/send`, interviewer, formWith('My view'))
    sent.assertStatus(200)
    const own = await client.get(`${url}/form`).withInertia().loginAs(interviewer)
    assert.include(own.text(), 'My view')
    assert.notInclude(own.text(), 'Form about')
    for (const [method, path] of [
      ['get', '/forms'],
      ['get', '/forms.csv'],
      ['post', '/forms/reading'],
    ] as const) {
      const refused = await send(client, method, `${url}${path}`, interviewer)
      refused.assertStatus(403)
    }

    await beginForm(shown.application.id, recruiter)
    await sendForm(shown.application.id, recruiter, formWith('Third view'))
    const theirs = await client.get(`${url}/forms`).withInertia().loginAs(recruiter)
    assert.include(theirs.text(), 'My view')
  })

  test('start on the list of those given to them, with their own talk', async ({
    client,
    assert,
  }) => {
    const { interviewer, shown } = await staffed()
    const list = await props(client, '/employer', interviewer)
    assert.notProperty(list, 'counts')
    assert.lengthOf(list.applicants, 1)
    assert.isNull(list.applicants[0].talk)

    await Talk.query().where('application_id', shown.application.id).delete()
    await talkWith(shown.application, [interviewer])
    const after = await props(client, '/employer', interviewer)
    assert.equal(after.applicants[0].talk.state, 'open')
    assert.equal(after.applicants[0].talk.place, 'https://meet.example/room')
  })

  test('do not see who else is on the team, and can leave', async ({ client, assert }) => {
    const { interviewer, company, owner } = await staffed()
    const page = await props(client, '/employer/company', interviewer)
    assert.deepEqual(
      page.members.map((member: { email: string }) => member.email),
      [interviewer.email]
    )
    assert.isEmpty(page.invitations)
    assert.notInclude(JSON.stringify(page), owner.email)
    const left = await send(client, 'post', '/employer/company/leave', interviewer)
    left.assertStatus(302)
    assert.isNull(await CompanyMember.findBy('user_id', interviewer.id))
    assert.lengthOf(await CompanyMember.query().where('company_id', company.id), 3)
    assert.lengthOf(await db.from('company_member_applicants'), 0)
  })
})

test.group('Hiring managers', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('handle the adverts given to them', async ({ client, assert }) => {
    const { manager, shown, job } = await staffed()
    const url = `/employer/applications/${shown.application.id}`
    const page = await props(client, url, manager)
    assert.equal(page.application.email, shown.candidate.email)
    assert.lengthOf(page.application.notes, 1)
    const moved = await send(client, 'post', `${url}/status`, manager, { status: 'rejected' })
    moved.assertStatus(302)
    await shown.application.refresh()
    assert.equal(shown.application.status, 'rejected')
    const closed = await send(client, 'post', `/employer/jobs/${job.id}/close`, manager)
    closed.assertStatus(302)
    await job.refresh()
    assert.equal(job.status, 'closed')

    const offer = await props(client, `/employer/offers/${shown.offer.id}`, manager)
    assert.isFalse(offer.mayBind)
    assert.isFalse(offer.can.send)
    const sent = await send(client, 'post', `/employer/offers/${shown.offer.id}/send`, manager)
    sent.assertStatus(403)
  })

  test('approve the hours of whoever they hired', async ({ client, assert }) => {
    const { manager, job, owner } = await staffed()
    const { sheet } = await contractor(job, owner, 'Shown Contractor')
    await send(client, 'post', `/employer/work/weeks/${sheet.id}/approve`, manager, {
      version: sheet.version,
    })
    const row = await db.from('timesheets').where('id', sheet.id).first()
    assert.equal(row.status, 'approved')
  })

  test('ask people of the pool about their own adverts, without hearing of others', async ({
    client,
    assert,
  }) => {
    const world = await staffed()
    const secret = await hidden(world)
    const busy = await talent()
    await ask(busy.user, secret.job, world.owner, 'declined', DateTime.now())
    const asked = (publicId: string, jobId: number) =>
      send(client, 'post', `/employer/talent/${publicId}/requests`, world.manager, {
        jobId,
        message: 'We build ships and need a welder.',
      })

    // The advert is not one they could choose.
    const free = await talent()
    await asked(free.publicId, secret.job.id)
    assert.isNull(await ContactRequest.findBy('candidate_id', free.user.id))
    await asked(free.publicId, world.job.id)
    assert.isNotNull(await ContactRequest.findBy('candidate_id', free.user.id))

    const page = await props(client, `/employer/talent/${busy.publicId}`, world.manager)
    assert.equal(page.problem, 'Your company cannot ask this person at the moment.')
    const whole = await props(client, `/employer/talent/${busy.publicId}`, world.recruiter)
    assert.match(whole.problem, /not interested/)
    const list = await props(client, '/employer/contact-requests', world.manager)
    assert.lengthOf(list.requests, 1)
  })

  test('see nothing at all without an advert', async ({ client, assert }) => {
    const world = await staffed()
    await hidden(world)
    const fresh = await addMember(world.company, 'hiring_manager')
    const page = await props(client, '/employer', fresh)
    assert.deepEqual(page.counts.jobs, {})
    assert.deepEqual(page.counts.topJobs, [])
    const activity = await props(client, '/employer/activity', fresh)
    assert.isEmpty(activity.entries)
    const hiring = await props(client, '/employer/hiring?period=all', fresh)
    assert.isEmpty(hiring.jobs)
    const pool = await props(client, '/employer/talent', fresh)
    assert.isFalse(pool.allowed)
  })
})

test.group('Giving and taking', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('a recruiter gives an advert, and it is gone at the next click when taken', async ({
    client,
    assert,
  }) => {
    const { manager, recruiter, company } = await staffed()
    const job = await createJob(company, { title: 'Second' })
    const { id } = await memberOf(manager)
    const url = `/employer/jobs/${job.id}/hiring-managers`
    const page = `/employer/jobs/${job.id}/applicants`
    const no = await client.get(page).loginAs(manager)
    no.assertStatus(404)
    await send(client, 'put', url, recruiter, { members: [id] })
    const yes = await client.get(page).loginAs(manager)
    yes.assertStatus(200)
    const form = await props(client, `/employer/jobs/${job.id}/edit`, recruiter)
    assert.deepEqual(form.managers, [{ id, name: manager.fullName, chosen: true }])
    // A hiring manager gives adverts to nobody, and is not told who else has one.
    const own = await props(client, `/employer/jobs/${job.id}/edit`, manager)
    assert.isEmpty(own.managers)
    const raised = await send(client, 'put', url, manager, { members: [id] })
    raised.assertStatus(403)

    await send(client, 'put', url, recruiter, {})
    const gone = await client.get(page).loginAs(manager)
    gone.assertStatus(404)
    const log = await AuditLog.query().where('action', 'job.managers').orderBy('id')
    assert.deepEqual(
      log.map(({ meta }) => meta),
      [
        { added: manager.email, taken: '' },
        { added: '', taken: manager.email },
      ]
    )
  })

  test('only roles that are given something can be chosen, and only of this company', async ({
    client,
    assert,
  }) => {
    const { job, shown, owner, recruiter, interviewer, manager } = await staffed()
    const stranger = await createCompany()
    const foreign = await addMember(stranger.company, 'interviewer')
    const ids = await Promise.all(
      [owner, recruiter, manager, foreign].map(async (user) => {
        const { id: memberId } = await memberOf(user)
        return memberId
      })
    )
    const url = `/employer/applications/${shown.application.id}/interviewers`
    await send(client, 'put', url, manager, { members: ids })
    assert.lengthOf(await db.from('company_member_applicants'), 0)
    const { id } = await memberOf(interviewer)
    await send(client, 'put', url, manager, { members: [id, ...ids] })
    const rows = await db.from('company_member_applicants').select('member_id')
    assert.deepEqual(rows, [{ member_id: id }])

    await send(client, 'put', `/employer/jobs/${job.id}/hiring-managers`, owner, {
      members: [id, ...ids],
    })
    const adverts = await db.from('company_member_adverts').where('job_id', job.id)
    assert.lengthOf(adverts, 1)
  })

  test('being chosen for a talk gives an interviewer the applicant', async ({ client, assert }) => {
    const { shown, manager, interviewer, recruiter, company } = await staffed()
    await db.from('company_member_applicants').delete()
    const elsewhere = await addMember(company, 'hiring_manager')
    const people = async () => {
      const page = await props(
        client,
        `/employer/applications/${shown.application.id}/talk`,
        manager
      )
      return page.people as Array<{ id: number; isGiven: boolean }>
    }
    const choice = await people()
    assert.isTrue(choice.find(({ id }) => id === interviewer.id)?.isGiven)
    assert.isUndefined(choice.find(({ id }) => id === elsewhere.id))

    const put = (ids: number[]) =>
      send(client, 'put', `/employer/talks/${shown.talk.id}`, manager, {
        placeKind: 'link',
        place: 'https://meet.example/other',
        people: ids,
      })
    // A hiring manager without this advert cannot be brought in through a talk.
    await put([interviewer.id, elsewhere.id])
    assert.lengthOf(await db.from('company_member_applicants'), 0)
    await put([interviewer.id, recruiter.id])
    const page = await client
      .get(`/employer/applications/${shown.application.id}`)
      .loginAs(interviewer)
    page.assertStatus(200)
  })

  test('whoever loses the applicant is out of the talk', async ({ client, assert }) => {
    const { shown, recruiter, interviewer } = await staffed()
    await Talk.query().where('application_id', shown.application.id).delete()
    const talk = await talkWith(shown.application, [recruiter, interviewer])
    await pickTime(talk.id, {
      slotId: talk.slots[0].id,
      insteadOf: null,
      zone: 'Europe/Berlin',
    })
    await send(
      client,
      'put',
      `/employer/applications/${shown.application.id}/interviewers`,
      recruiter,
      { members: [] }
    )
    const left = await db.from('talk_people').where('talk_id', talk.id).select('user_id')
    assert.deepEqual(left, [{ user_id: recruiter.id }])
    // And the hourly round finds nothing more to do.
    assert.equal(await releaseAbsentPeople(), 0)
  })

  test('taking somebody out of a talk leaves them the applicant', async ({ assert }) => {
    const { shown, interviewer } = await staffed()
    await Talk.query().where('application_id', shown.application.id).delete()
    await talkWith(shown.application, [interviewer])
    assert.lengthOf(await db.from('company_member_applicants'), 1)
  })
})

test.group('Roles of members', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  const setRole = async (
    client: ApiClient,
    by: User,
    user: User,
    role: string,
    adverts?: number[]
  ) => {
    const { id } = await memberOf(user)
    return send(client, 'put', `/employer/company/members/${id}/role`, by, { role, adverts })
  }

  test('only owners give roles, also to themselves', async ({ client, assert }) => {
    const { owner, recruiter, manager, interviewer } = await staffed()
    for (const user of [recruiter, manager, interviewer]) {
      const raised = await setRole(client, user, user, 'owner')
      raised.assertStatus(403)
      const invited = await send(client, 'post', '/employer/company/invitations', user, {
        email: 'friend@example.com',
        role: 'owner',
      })
      invited.assertStatus(403)
    }
    const odd = await setRole(client, owner, recruiter, 'member')
    odd.assertStatus(422)
    const { role } = await memberOf(recruiter)
    assert.equal(role, 'recruiter')
  })

  test('counts at the next request, for pages, files and JSON', async ({ client, assert }) => {
    const { owner, recruiter, shown, job } = await staffed()
    await db
      .from('applications')
      .where('id', shown.application.id)
      .update({ cv_path: await storedCv(), cv_name: 'cv.pdf' })
    const link = cvUrl('application', shown.application.id)
    const page = `/employer/applications/${shown.application.id}`
    const before = await client.get(link).loginAs(recruiter)
    before.assertStatus(200)

    await setRole(client, owner, recruiter, 'interviewer')
    for (const url of [link, page]) {
      const response = await client.get(url).loginAs(recruiter)
      response.assertStatus(404)
    }
    const list = await client.get(`/employer/jobs/${job.id}/applicants.csv`).loginAs(recruiter)
    list.assertStatus(403)
    const draft = await send(client, 'post', '/employer/jobs/draft', recruiter, { notes: 'x' })
    draft.assertStatus(403)
    assert.isString(draft.body().message)

    // The link works again with the applicant, since it is asked every time.
    await giveApplicant(recruiter, shown.application)
    const after = await client.get(link).loginAs(recruiter)
    after.assertStatus(200)
  })

  test('the adverts go with the role, and with the next role they are gone', async ({
    client,
    assert,
  }) => {
    const { owner, recruiter, job, company } = await staffed()
    const foreign = await createCompany()
    const other = await createJob(foreign.company)
    await setRole(client, owner, recruiter, 'hiring_manager', [job.id, other.id])
    const { id } = await memberOf(recruiter)
    const given = () => db.from('company_member_adverts').where('member_id', id).select('job_id')
    assert.deepEqual(await given(), [{ job_id: job.id }])
    const log = await AuditLog.findByOrFail('action', 'member.role')
    assert.deepEqual(log.meta, {
      email: recruiter.email,
      from: 'recruiter',
      role: 'hiring_manager',
      adverts: 1,
    })

    // Changing the adverts only, and leaving the list out, which clears it.
    await setRole(client, owner, recruiter, 'hiring_manager', [])
    assert.isEmpty(await given())
    await setRole(client, owner, recruiter, 'hiring_manager', [job.id])
    await setRole(client, owner, recruiter, 'recruiter')
    assert.isEmpty(await given())
    const page = await props(client, `/employer/company/members/${id}`, owner)
    assert.equal(page.member.role, 'recruiter')
    assert.lengthOf(page.adverts, await countJobs(company))
  })

  test('whoever becomes an interviewer keeps the applicants of the talks ahead', async ({
    client,
    assert,
  }) => {
    const { owner, recruiter, job, shown } = await staffed()
    await Talk.query().where('application_id', shown.application.id).delete()
    const talk = await talkWith(shown.application, [recruiter])
    const past = await fullApplicant(job, recruiter, 'Earlier Person')
    await pickTime(past.talk.id, {
      slotId: past.talk.slots[0].id,
      insteadOf: null,
      zone: 'Europe/Berlin',
    })
    await db
      .from('talk_slots')
      .where('talk_id', past.talk.id)
      .update({ starts_at: hour(-3), ends_at: hour(-3, 1) })

    await setRole(client, owner, recruiter, 'interviewer')
    const { id } = await memberOf(recruiter)
    const kept = await db.from('company_member_applicants').where('member_id', id)
    assert.deepEqual(
      kept.map((row) => row.application_id),
      [shown.application.id]
    )
    assert.lengthOf(await db.from('talk_people').where('talk_id', talk.id), 1)

    // As a hiring manager without the advert they cannot open it, so they are out.
    await setRole(client, owner, recruiter, 'hiring_manager', [])
    assert.lengthOf(await db.from('talk_people').where('talk_id', talk.id), 0)
  })

  test('the last owner stays', async ({ client, assert }) => {
    const { owner, recruiter, company } = await staffed()
    for (const role of ['recruiter', 'hiring_manager', 'interviewer']) {
      const response = await setRole(client, owner, owner, role)
      response.assertFlashMessage(
        'error',
        'A company needs at least one owner. Make someone else owner first.'
      )
    }
    const left = await send(client, 'post', '/employer/company/leave', owner)
    left.assertFlashMessage(
      'error',
      'You are the only owner. Make someone else owner before you leave.'
    )
    await assert.rejects(() => deleteAccount(owner), DeletionRefused as any)

    await setRole(client, owner, recruiter, 'owner')
    await setRole(client, owner, owner, 'hiring_manager')
    const seat = await seatOf(owner)
    assert.isFalse(seat!.membership.may('team.manage'))
    const owners = await CompanyMember.query().where({ company_id: company.id, role: 'owner' })
    assert.deepEqual(
      owners.map(({ userId }) => userId),
      [recruiter.id]
    )
  })

  test('an owner who steps down leaves no way back through an invitation', async ({
    client,
    assert,
  }) => {
    const { owner, company } = await staffed()
    const second = await addMember(company, 'owner')
    const invite = (by: User, email: string) =>
      send(client, 'post', '/employer/company/invitations', by, { email, role: 'owner' })
    await invite(second, 'self@example.com')
    await invite(owner, 'other@example.com')
    await invite(second, 'taken-over@example.com')
    const taken = await CompanyInvitation.findByOrFail('email', 'taken-over@example.com')
    await send(client, 'post', `/employer/company/invitations/${taken.id}/resend`, owner)

    await setRole(client, owner, second, 'recruiter')
    const left = await CompanyInvitation.query().where('company_id', company.id).orderBy('email')
    assert.deepEqual(
      left.map(({ email }) => email),
      ['other@example.com', 'taken-over@example.com']
    )
  })

  test('an invitation carries the role, and it counts from the first page', async ({
    client,
    assert,
  }) => {
    const { owner, company } = await staffed()
    const { token, tokenHash } = CompanyInvitation.newToken()
    await CompanyInvitation.create({
      companyId: company.id,
      email: 'talks@example.com',
      role: 'interviewer',
      tokenHash,
      invitedById: owner.id,
      expiresAt: DateTime.now().plus({ days: 7 }),
    })
    const page = await client.get(`/invitations/${token}`).withInertia()
    assert.equal((page.inertiaProps as any).role, 'Interviewer')
    await client
      .post(`/invitations/${token}`)
      .form({
        fullName: 'Ina Terview',
        password: 'a-long-password',
        passwordConfirmation: 'a-long-password',
      })
      .withCsrfToken()
      .redirects(0)
    const user = await User.findByOrFail('email', 'talks@example.com')
    const start = await props(client, '/employer', user)
    assert.deepEqual(start.applicants, [])
    assert.deepEqual(
      start.rights,
      TEAM_RIGHTS.filter((right) => roleMay('interviewer', right))
    )
    const log = await AuditLog.findByOrFail('action', 'member.join')
    assert.equal(log.meta.role, 'interviewer')
  })
})

test.group('Around the employer area', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('a draft and its preview open for those who have the advert', async ({ client }) => {
    const { company, recruiter, manager, interviewer } = await staffed()
    const draft = await createJob(company, { title: 'Draft', status: 'draft' })
    const open = async (user: User, status: number) => {
      const response = await client.get(draft.path).loginAs(user)
      response.assertStatus(status)
    }
    await open(recruiter, 200)
    await open(manager, 404)
    await open(interviewer, 404)
    await giveAdvert(manager, draft)
    await open(manager, 200)
  })

  test('a CV from the pool opens for those who have the advert it was given for', async ({
    client,
  }) => {
    const world = await staffed()
    const secret = await createJob(world.company, { title: 'Hidden' })
    const key = await storedCv()
    const make = async (job: Job) => {
      const { user } = await talent()
      const request = await ask(user, job, world.owner, 'accepted', DateTime.now())
      await request.merge({ sharedCvPath: key, sharedCvName: 'cv.pdf' }).save()
      return cvUrl('contact', request.id)
    }
    const expected = [
      [world.manager, await make(world.job), 200],
      [world.manager, await make(secret), 404],
      [world.interviewer, await make(world.job), 404],
      [world.recruiter, await make(secret), 200],
    ] as const
    for (const [person, url, status] of expected) {
      const response = await client.get(url).loginAs(person)
      response.assertStatus(status)
    }
  })

  test('mail goes to those who may deal with it and can open it', async ({ assert }) => {
    const { company, owner, recruiter, manager, interviewer, job, shown } = await staffed()
    const other = await createJob(company)
    const theirs = await createApplication(other)
    const everybody = [owner.email, recruiter.email]
    const about = { applicationId: shown.application.id }

    assert.sameMembers(await mailAddressesOf(company.id, 'applications', about), [
      ...everybody,
      manager.email,
    ])
    assert.sameMembers(
      await mailAddressesOf(company.id, 'interviews', { applicationId: theirs.id }),
      everybody
    )
    assert.sameMembers(await mailAddressesOf(company.id, 'adverts', { jobId: job.id }), [
      ...everybody,
      manager.email,
    ])
    assert.sameMembers(await mailAddressesOf(company.id, 'work', 'company'), everybody)
    // Neither the right nor the advert alone is enough.
    assert.sameMembers(
      await mailAddressesOf(company.id, 'work', { jobId: job.id }, { needs: 'invoices.issue' }),
      everybody
    )
    assert.deepEqual(
      await mailAddressesOf(company.id, 'adverts', 'company', { needs: 'company.update' }),
      [owner.email]
    )
    assert.notInclude(await mailAddressesOf(company.id, 'interviews', about), interviewer.email)
  })

  test('the bell rings for them too, and forgets what was taken from them', async ({ assert }) => {
    mail.restore()
    const { recruiter, manager, interviewer, shown } = await staffed()
    await db.from('background_jobs').delete()
    await db.transaction((trx) =>
      tellCompany({ what: 'application_received' }, shown.application.id, trx)
    )
    await drainJobs(DateTime.now().plus({ minutes: 1 }))
    const linesOf = async (user: User) => {
      const { lines } = await itemsOf(user)
      return lines.length
    }
    assert.equal(await linesOf(recruiter), 1)
    assert.equal(await linesOf(manager), 1)
    assert.equal(await linesOf(interviewer), 0)

    await db.from('company_member_adverts').delete()
    assert.equal(await linesOf(manager), 0)
    assert.equal(await countUnread(manager.id, '/'), 0)
    assert.equal(await linesOf(recruiter), 1)
  })

  test('each hiring manager gets an email about the weeks they can open', async ({ assert }) => {
    const { mails } = mail.fake()
    const world = await staffed()
    const { company, owner, recruiter, manager, job } = world
    await contractor(job, owner, 'Shown Contractor')
    await contractor(await createJob(company), owner, 'Hidden Contractor')
    await addMember(company, 'hiring_manager')
    await db
      .from('timesheets')
      .update({ submitted_at: DateTime.now().minus({ hours: 2 }).toJSDate() })
    mails.clear()
    assert.equal(await announceWaitingWeeks(), 2)

    const texts = await Promise.all(
      mails.queued().map(async (message) => {
        await message.buildWithContents()
        const sent = message.message.toObject().message as any
        return { subject: sent.subject as string, text: `${sent.text}${sent.html}`, sent }
      })
    )
    const forManager = texts.find(({ sent }) => JSON.stringify(sent.to).includes(manager.email))!
    const forAll = texts.find(({ sent }) =>
      JSON.stringify([sent.to, sent.bcc]).includes(owner.email)
    )!
    assert.include(JSON.stringify([forAll.sent.to, forAll.sent.bcc]), recruiter.email)
    assert.notInclude(forManager.text, 'Hidden Contractor')
    assert.include(forManager.text, 'Shown Contractor')
    assert.include(forAll.text, 'Hidden Contractor')

    // Queued before the role changed: read again when it is sent.
    const data = { companyId: company.id, userId: manager.id }
    assert.isNotNull(await TimesheetsWaitingNotification.fromQueue(data))
    await db.from('company_member_adverts').delete()
    assert.isNull(await TimesheetsWaitingNotification.fromQueue(data))
  })

  test('the candidate goes, and nobody keeps them on a list', async ({ client, assert }) => {
    const { shown, interviewer } = await staffed()
    await deleteAccount(shown.candidate)
    const page = await props(client, '/employer', interviewer)
    assert.isEmpty(page.applicants)
  })

  test('admins are owners of the house company without a row', async ({ client, assert }) => {
    const { company } = await createCompany()
    await db.from('companies').where('id', company.id).update({ is_house: true })
    const admin = await createUser({ role: 'admin' })
    const seat = await seatOf(admin)
    assert.isNull(seat!.membership.id)
    assert.isTrue(TEAM_RIGHTS.every((right) => seat!.membership.may(right)))
    const page = await props(client, '/employer/company', admin)
    assert.deepEqual(page.rights, TEAM_RIGHTS)
    // Elsewhere an admin has no company, and nobody else has rights.
    const jobs = await props(client, '/jobs', admin)
    assert.isEmpty(jobs.rights)
    const guest = await client.get('/jobs').withInertia()
    assert.isEmpty((guest.inertiaProps as any).rights)
  })
})

/** Two owners at the same moment need connections of their own. */
test.group('Two owners step down together', (group) => {
  const companies: Company[] = []
  const users: User[] = []
  group.each.teardown(() => removeCommitted(companies, users))

  test('one of them stays', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const second = await addMember(company, 'owner')
    companies.push(company)
    users.push(owner, second)
    const members = await Promise.all([owner, second].map(memberOf))
    await Promise.all(
      [owner, second].map((user, index) =>
        send(client, 'put', `/employer/company/members/${members[index].id}/role`, user, {
          role: 'recruiter',
        })
      )
    )
    const left = await CompanyMember.query().where({ company_id: company.id, role: 'owner' })
    assert.lengthOf(left, 1)
  })
})

async function countJobs(company: Company) {
  const row = await db.from('jobs').where('company_id', company.id).count('* as total').first()
  return Number(row.total)
}

/** A file in the storage of the tests. */
async function storedCv() {
  const key = `cvs/${randomUUID()}.pdf`
  await mkdir(join(storageRoot(), 'cvs'), { recursive: true })
  await writeFile(join(storageRoot(), key), '%PDF-1.4 test')
  return key
}
