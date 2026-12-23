import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { ApiClient } from '@japa/api-client'
import type Application from '#models/application'
import AuditLog from '#models/audit_log'
import CandidateProfile from '#models/candidate_profile'
import type Company from '#models/company'
import CompanyMember from '#models/company_member'
import ContactRequest from '#models/contact_request'
import type Job from '#models/job'
import Project from '#models/project'
import ProjectEvent from '#models/project_event'
import ProjectPerson from '#models/project_person'
import TalentProfile from '#models/talent_profile'
import type User from '#models/user'
import ProjectNewsNotification from '#mails/project_news_notification'
import ProjectOfferNotification from '#mails/project_offer_notification'
import ProjectTeamNotification from '#mails/project_team_notification'
import { calendarDate } from '#domain/availability'
import { addDays, type PlaceStatus } from '#domain/projects'
import { deleteAccount } from '#services/account_deletion'
import { moveApplication } from '#services/pipeline_service'
import { addSkill } from '#services/profile_service'
import {
  acceptPlace,
  closeProject,
  endOldOffers,
  offerNext,
  offerPlaces,
  offerStamp,
} from '#services/project_places'
import { setCompanyHidden, switchOff, switchOn } from '#services/talent_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  drainJobs,
} from '#tests/helpers'

const today = calendarDate()
const answerBy = addDays(today, 7)

function post(client: ApiClient, user: User, url: string, body = {}) {
  return client.post(url).json(body).withCsrfToken().loginAs(user).redirects(0)
}

async function see(client: ApiClient, user: User, url: string) {
  const response = await client.get(url).withInertia().loginAs(user)
  response.assertStatus(200)
  return response.inertiaProps as any
}

/** A company with an advert and a project that it feeds. */
async function createProject(
  overrides: Partial<{ places: number; startsOn: string; endsOn: string | null }> = {},
  hiring?: { company: Company; owner: User; job: Job }
) {
  const { company, owner } = hiring ?? (await createCompany())
  const job = hiring?.job ?? (await createJob(company))
  const project = await Project.create({
    companyId: company.id,
    title: 'Harbour',
    description: 'Eight weeks of building the new booking system.',
    places: overrides.places ?? 1,
    startsOn: overrides.startsOn ?? addDays(today, 30),
    endsOn: overrides.endsOn === undefined ? addDays(today, 90) : overrides.endsOn,
    skills: [{ slug: 'typescript', name: 'TypeScript', required: true, minYears: null }],
    revision: 1,
  })
  await project.related('adverts').attach([job.id])
  return { company, owner, job, project, base: `/employer/projects/${project.id}` }
}

async function applicants(job: Job, count: number) {
  const list: Array<{ user: User; application: Application }> = []
  for (let i = 0; i < count; i++) {
    const user = await createUser({ fullName: `Applicant ${i + 1}` })
    list.push({ user, application: await createApplication(job, user) })
  }
  return list
}

type Setup = Awaited<ReturnType<typeof createProject>>

/** Offers without the page, to everybody given. */
function offer({ company, project, owner }: Setup, people: Array<{ application: Application }>) {
  return offerPlaces(
    company,
    project.id,
    owner,
    { applications: people.map((person) => person.application.id), contacts: [] },
    { answerBy, moreThanOpen: true }
  )
}

const placeOf = (project: Project, user: User) =>
  ProjectPerson.query().where('project_id', project.id).where('candidate_id', user.id).firstOrFail()

async function sayYes(project: Project, user: User) {
  const place = await placeOf(project, user)
  return acceptPlace(user, place.id, offerStamp(place, await Project.findOrFail(project.id)))
}

/** In the order in which the people were made. */
const statuses = async (project: Project) => {
  const rows = await ProjectPerson.query().where('project_id', project.id).orderBy('candidate_id')
  return rows.map((row) => row.status)
}

const counts = async (project: Project) => {
  const all = await statuses(project)
  return (status: PlaceStatus) => all.filter((other) => other === status).length
}

/** Somebody in the pool, with a surname that must not get out. */
async function createTalent() {
  const user = await createUser({ fullName: 'Casey Secretname' })
  await CandidateProfile.create({ userId: user.id, headline: 'Backend developer' })
  await addSkill(user.id, { name: 'TypeScript', years: 6 })
  await switchOn(user)
  return { user, profile: await TalentProfile.findOrFail(user.id) }
}

function createContact(
  job: Job,
  user: User,
  status: ContactRequest['status'] = 'accepted',
  sharedName: string | null = 'Casey Secretname'
) {
  return ContactRequest.create({
    candidateId: user.id,
    companyId: job.companyId,
    jobId: job.id,
    kind: 'talk',
    message: 'Hello',
    status,
    expiresAt: DateTime.now().plus({ days: 7 }),
    answeredAt: status === 'accepted' ? DateTime.now() : null,
    sharedName: status === 'accepted' ? sharedName : null,
  })
}

function setup(group: any) {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(async () => {
    await limiter.clear()
    mail.fake()
    return () => mail.restore()
  })
}

const form = {
  title: 'Harbour',
  description: 'Eight weeks of building the new booking system.',
  places: 40,
  startsOn: addDays(today, 30),
  endsOn: addDays(today, 90),
  tags: ['TypeScript', 'Go'],
  requirements: [{ tag: 'Go', required: true, minYears: 2 }],
}

test.group('Projects: the project', (group) => {
  setup(group)

  test('saved with its skills and the company its own adverts only', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const other = await createCompany()
    const job = await createJob(company)
    const theirs = await createJob(other.company)
    await post(client, owner, '/employer/projects', { ...form, adverts: [job.id, theirs.id] })
    const project = await Project.query().preload('adverts').firstOrFail()
    assert.include(project.$attributes, { companyId: company.id, places: 40, client: null })
    assert.deepEqual(
      project.adverts.map((advert) => advert.id),
      [job.id]
    )
    assert.deepEqual(
      project.skills.map(({ slug, required, minYears }) => [slug, required, minYears]),
      [
        ['go', true, 2],
        ['typescript', false, null],
      ]
    )
    const props = await see(client, owner, `/employer/projects/${project.id}`)
    assert.equal(props.project.startsOn, form.startsOn)
    assert.deepEqual(props.counts, { places: 40, placed: 0, offered: 0, waiting: 0 })
    const list = await see(client, owner, '/employer/projects')
    assert.lengthOf(list.projects, 1)
    const log = await AuditLog.firstOrFail()
    assert.equal(log.action, 'project.create')
  })

  test('refuses what cannot be', async ({ client, assert }) => {
    const { owner } = await createCompany()
    for (const wrong of [
      { places: 0 },
      { places: 501 },
      { startsOn: '2027-02-30' },
      { endsOn: addDays(form.startsOn, -1) },
      { startsOn: addDays(today, -30), endsOn: addDays(today, -3) },
      { description: 'Short' },
      { tags: Array.from({ length: 9 }, (_, index) => `Skill ${index}`) },
    ]) {
      const response = await post(client, owner, '/employer/projects', { ...form, ...wrong })
      response.assertHeader('location', '/employer/projects/new')
    }
    assert.lengthOf(await Project.all(), 0)
  })

  test('nobody outside the company gets near it', async ({ client, assert }) => {
    const mine = await createProject()
    const [person] = await applicants(mine.job, 1)
    await offer(mine, [person])
    const place = await placeOf(mine.project, person.user)
    const { owner: stranger } = await createCompany()
    for (const path of ['', '/edit', '/people', '/pool']) {
      const page = await client.get(mine.base + path).loginAs(stranger)
      page.assertStatus(404)
    }
    for (const [path, body] of [
      ['/copy', {}],
      ['/close', {}],
      ['/reopen', {}],
      ['/offers', { applications: [person.application.id], answerBy }],
      ['/next', { people: [place.id], answerBy }],
      ['/take-out', { people: [place.id], reason: 'Because' }],
      [`/people/${place.id}/position`, { position: 1, reason: 'Because' }],
    ] as const) {
      const response = await post(client, stranger, mine.base + path, body)
      response.assertStatus(404)
    }
    const otherCandidate = await createUser()
    const page = await client.get(`/project-places/${place.id}`).loginAs(otherCandidate)
    page.assertStatus(404)
    const yes = await post(client, otherCandidate, `/project-places/${place.id}/accept`, {
      stamp: '1.1',
    })
    yes.assertStatus(404)
    assert.deepEqual(await statuses(mine.project), ['offered'])
  })

  test('places cannot go below those that are taken', async ({ client, assert }) => {
    const mine = await createProject({ places: 3 })
    const people = await applicants(mine.job, 3)
    await offer(mine, people)
    await sayYes(mine.project, people[0].user)
    await sayYes(mine.project, people[1].user)
    const save = (places: number) =>
      client
        .put(mine.base)
        .json({ ...form, places, startsOn: mine.project.startsOn, endsOn: mine.project.endsOn })
        .withCsrfToken()
        .loginAs(mine.owner)
        .redirects(0)
    const refused = await save(1)
    refused.assertHeader('location', `${mine.base}/edit`)
    await mine.project.refresh()
    assert.equal(mine.project.places, 3)
    // Below those taken and offered is fine: the third yes goes on the list.
    await save(2)
    await mine.project.refresh()
    assert.equal(mine.project.places, 2)
    assert.equal(await sayYes(mine.project, people[2].user), 'waiting')
  })

  test('new dates are told to everybody in it', async ({ client, assert }) => {
    const mine = await createProject({ places: 1 })
    const [placed, waiting, declined] = await applicants(mine.job, 3)
    await offer(mine, [placed, waiting, declined])
    await sayYes(mine.project, placed.user)
    await sayYes(mine.project, waiting.user)
    const no = await placeOf(mine.project, declined.user)
    await post(client, declined.user, `/project-places/${no.id}/decline`)
    const { mails } = mail.fake()
    const save = (body: object) =>
      client
        .put(mine.base)
        .json({ ...form, places: 1, ...body })
        .withCsrfToken()
        .loginAs(mine.owner)
        .redirects(0)
    await save({ startsOn: mine.project.startsOn, endsOn: mine.project.endsOn, title: 'Port' })
    mails.assertNotQueued(ProjectNewsNotification)
    await save({ startsOn: addDays(today, 40), endsOn: addDays(today, 100) })
    mails.assertQueuedCount(ProjectNewsNotification, 2)
    for (const { user } of [placed, waiting]) {
      mails.assertQueued(ProjectNewsNotification, (message) => message.userId === user.id)
    }
    await mine.project.refresh()
    assert.equal(mine.project.revision, 3)
  })

  test('a copy has everything but the people', async ({ client, assert }) => {
    const mine = await createProject({ places: 5 })
    await offer(mine, await applicants(mine.job, 2))
    const response = await post(client, mine.owner, `${mine.base}/copy`)
    const copy = await Project.query().preload('adverts').orderBy('id', 'desc').firstOrFail()
    response.assertHeader('location', `/employer/projects/${copy.id}/edit`)
    assert.include(copy.$attributes, {
      title: 'Harbour',
      places: 5,
      startsOn: mine.project.startsOn,
      closedAt: null,
    })
    assert.lengthOf(copy.adverts, 1)
    assert.deepEqual(await statuses(copy), [])
  })

  test('deleted only when nobody was ever asked', async ({ client, assert }) => {
    const mine = await createProject()
    const remove = () => client.delete(mine.base).withCsrfToken().loginAs(mine.owner).redirects(0)
    await offer(mine, await applicants(mine.job, 1))
    await remove()
    assert.isNotNull(await Project.find(mine.project.id))
    await ProjectPerson.query().delete()
    await remove()
    assert.isNull(await Project.find(mine.project.id))
  })

  test('closing ends offers and the list, and leaves the places', async ({ client, assert }) => {
    const mine = await createProject({ places: 1 })
    const [placed, waiting, offered] = await applicants(mine.job, 3)
    await offer(mine, [placed, waiting, offered])
    await sayYes(mine.project, placed.user)
    await sayYes(mine.project, waiting.user)
    const { mails } = mail.fake()
    await post(client, mine.owner, `${mine.base}/close`)
    assert.deepEqual(await statuses(mine.project), ['placed', 'removed', 'removed'])
    mails.assertQueuedCount(ProjectNewsNotification, 2)
    const again = await post(client, mine.owner, `${mine.base}/offers`, {
      applications: [offered.application.id],
      answerBy,
    })
    again.assertStatus(422)
    await post(client, mine.owner, `${mine.base}/reopen`)
    await offer(mine, [offered])
    assert.deepEqual(await statuses(mine.project), ['placed', 'removed', 'offered'])
  })
})

test.group('Projects: offering places', (group) => {
  setup(group)

  test('forty people in one step, with who was left out and why', async ({ client, assert }) => {
    const mine = await createProject({ places: 40 })
    const people = await applicants(mine.job, 40)
    await people[0].application.merge({ status: 'withdrawn' }).save()
    await people[1].application.merge({ status: 'rejected' }).save()
    await offer(mine, [people[2], people[3]])
    const no = await placeOf(mine.project, people[3].user)
    await post(client, people[3].user, `/project-places/${no.id}/decline`)
    const elsewhere = await createProject()
    const [stranger] = await applicants(elsewhere.job, 1)
    const { mails } = mail.fake()
    const response = await post(client, mine.owner, `${mine.base}/offers`, {
      applications: [...people, stranger].map((person) => person.application.id),
      answerBy,
    })
    response.assertStatus(200)
    const { offered, leftOut } = response.body()
    assert.lengthOf(offered, 36)
    assert.sameDeepMembers(leftOut, [
      { name: 'Applicant 1', reason: 'withdrew the application' },
      { name: 'Applicant 2', reason: 'was rejected, and that has to be taken back first' },
      { name: 'Applicant 3', reason: 'has an offer already' },
      { name: 'Applicant 4', reason: 'said no' },
      {
        name: 'One of those chosen',
        reason: 'cannot be found among the people of this project any more',
      },
    ])
    mails.assertQueuedCount(ProjectOfferNotification, 36)
    const audit = await AuditLog.query().where('action', 'project.offer').firstOrFail()
    assert.include(audit.meta!, { people: 36, leftOut: 5 })
    assert.notInclude(JSON.stringify(audit.meta), 'Applicant')
  })

  test('more offers than places need a tick, or nobody is asked', async ({ client, assert }) => {
    const mine = await createProject({ places: 2 })
    const people = await applicants(mine.job, 3)
    const ask = (body = {}) =>
      post(client, mine.owner, `${mine.base}/offers`, {
        applications: people.map((person) => person.application.id),
        answerBy,
        ...body,
      })
    const refused = await ask()
    refused.assertStatus(422)
    assert.include(refused.body().error, 'Nobody was asked yet')
    assert.lengthOf(await ProjectPerson.all(), 0)
    const sent = await ask({ moreThanOpen: true })
    sent.assertStatus(200)
    assert.deepEqual(await statuses(mine.project), ['offered', 'offered', 'offered'])
    const place = await placeOf(mine.project, people[0].user)
    const props = await see(client, people[0].user, `/project-places/${place.id}`)
    assert.isTrue(props.place.moreAsked)
    assert.isFalse(props.place.isFull)
  })

  test('somebody the company has no relation with cannot be asked', async ({ client, assert }) => {
    const mine = await createProject()
    const other = await createJob(mine.company, { title: 'Another advert' })
    const elsewhere = await createProject()
    const [unlinked] = await applicants(other, 1)
    const [stranger] = await applicants(elsewhere.job, 1)
    const { user } = await createTalent()
    const pending = await createContact(mine.job, user, 'pending')
    const { user: another } = await createTalent()
    const theirs = await createContact(elsewhere.job, another)
    const response = await post(client, mine.owner, `${mine.base}/offers`, {
      applications: [unlinked.application.id, stranger.application.id],
      contacts: [pending.id, theirs.id],
      answerBy,
      moreThanOpen: true,
    })
    assert.deepEqual(response.body().offered, [])
    assert.deepEqual(
      response.body().leftOut.map((person: { name: string }) => person.name),
      ['4 of those chosen']
    )
    assert.lengthOf(await ProjectPerson.all(), 0)
    const page = await see(client, mine.owner, `${mine.base}/people?show=everybody`)
    assert.deepEqual(page.people, [])
  })

  test('the pool stays nameless until somebody says yes', async ({ client, assert }) => {
    const mine = await createProject()
    const { user, profile } = await createTalent()
    // Also an applicant: the pool must not give that away.
    await createApplication(mine.job, user)
    const pool = await see(client, mine.owner, `${mine.base}/pool`)
    assert.lengthOf(pool.pool.people, 1)
    const [entry] = pool.pool.people
    assert.equal(entry.candidate.id, profile.publicId)
    assert.notInclude(JSON.stringify(pool), 'Secretname')
    assert.notInclude(JSON.stringify(pool), user.email)
    assert.notProperty(entry, 'userId')
    assert.deepEqual(Object.keys(entry).sort(), ['asked', 'candidate', 'match'])
    // Nor do the people with names say who is in the pool.
    const known = await see(client, mine.owner, `${mine.base}/people`)
    assert.notInclude(JSON.stringify(known), profile.publicId)
    assert.notProperty(known.people[0], 'candidateId')

    const second = await createTalent()
    await createContact(mine.job, second.user, 'pending')
    const before = await see(client, mine.owner, `${mine.base}/people?show=everybody`)
    assert.lengthOf(before.people, 1)
    await ContactRequest.query()
      .where('candidate_id', second.user.id)
      .update({ status: 'accepted', shared_name: 'Casey Secretname' })
    const after = await see(client, mine.owner, `${mine.base}/people`)
    assert.lengthOf(after.people, 2)
    const contact = after.people.find((person: { type: string }) => person.type === 'contact')
    assert.equal(contact.name, 'Casey Secretname')
    assert.isTrue(contact.match.known)
    const left = await see(client, mine.owner, `${mine.base}/pool`)
    assert.lengthOf(left.pool.people, 1)
  })

  test('the pool needs an open advert, and respects who hides', async ({ client, assert }) => {
    const mine = await createProject()
    const { user } = await createTalent()
    const pool = async () => {
      const props = await see(client, mine.owner, `${mine.base}/pool`)
      return props.pool
    }
    await setCompanyHidden(user, mine.company.name, true)
    assert.include(await pool(), { total: 0 })
    await setCompanyHidden(user, mine.company.name, false)
    assert.include(await pool(), { total: 1 })
    await mine.job.merge({ status: 'closed' }).save()
    assert.isNull(await pool())
  })

  test('hiding and switching off look the same and end the offer', async ({ client, assert }) => {
    const seen: unknown[] = []
    const ways = [
      (user: User, company: Company) => setCompanyHidden(user, company.name, true),
      (user: User) => switchOff(user),
    ]
    for (const hide of ways) {
      const mine = await createProject({ places: 2 })
      const { user } = await createTalent()
      const contact = await createContact(mine.job, user)
      const ask = async () => {
        const body = { contacts: [contact.id], answerBy }
        const response = await post(client, mine.owner, `${mine.base}/offers`, body)
        return response.body()
      }
      assert.deepEqual(await ask(), { offered: ['Casey Secretname'], leftOut: [] })
      await hide(user, mine.company)
      const project = await see(client, mine.owner, mine.base)
      const people = await see(client, mine.owner, `${mine.base}/people?show=everybody`)
      const { offered, leftOut } = await ask()
      assert.deepEqual(offered, [])
      seen.push([
        project.others.map((person: any) => [person.name, person.status, person.reason]),
        people.people.map((person: any) => [person.name, person.problem, person.match]),
        leftOut,
      ])
    }
    assert.deepEqual(seen[0], seen[1])
    assert.include(JSON.stringify(seen[0]), '"ended"')
  })

  test('a suspended company offers nothing', async ({ client, assert }) => {
    const mine = await createProject()
    const [asked, other] = await applicants(mine.job, 2)
    await offer(mine, [asked])
    await mine.company.merge({ suspendedAt: DateTime.now() }).save()
    await assert.rejects(() => offer(mine, [other]), /suspended/)
    await assert.rejects(() => sayYes(mine.project, asked.user), /suspended/)
    const place = await placeOf(mine.project, asked.user)
    await post(client, asked.user, `/project-places/${place.id}/decline`)
    assert.deepEqual(await statuses(mine.project), ['declined'])
  })

  test('whoever does not answer twice is not asked a third time', async ({ assert }) => {
    const mine = await createProject()
    const [person] = await applicants(mine.job, 1)
    for (let round = 0; round < 2; round++) {
      const { offered } = await offer(mine, [person])
      assert.lengthOf(offered, 1)
      await db.from('project_people').update({ expires_at: new Date(Date.now() - 120_000) })
      await assert.rejects(() => sayYes(mine.project, person.user), /over/)
      assert.deepEqual(await statuses(mine.project), ['ended'])
    }
    const third = await offer(mine, [person])
    assert.deepEqual(third.leftOut, [{ name: 'Applicant 1', reason: 'has not answered twice' }])
  })

  test('the scheduler ends old offers once', async ({ assert }) => {
    const mine = await createProject()
    await offer(mine, await applicants(mine.job, 2))
    assert.equal(await endOldOffers(), 0)
    const later = new Date(Date.now() + 9 * 86_400_000)
    await db
      .from('project_people')
      .limit(1)
      .update({ expires_at: new Date(0) })
    assert.equal(await endOldOffers(later), 2)
    assert.equal(await endOldOffers(later), 0)
  })

  test('thirty steps an hour', async ({ client, assert }) => {
    const mine = await createProject()
    const codes = []
    for (let i = 0; i < 31; i++) {
      const response = await post(client, mine.owner, `${mine.base}/offers`, { answerBy })
      codes.push(response.status())
    }
    assert.equal(codes[29], 422)
    assert.equal(codes[30], 429)
  })
})

test.group('Projects: the answers', (group) => {
  setup(group)

  test('a yes takes a place, and one too many waits', async ({ client, assert }) => {
    const mine = await createProject({ places: 1 })
    const [first, second] = await applicants(mine.job, 2)
    await offer(mine, [first, second])
    const { mails } = mail.fake()
    const answer = async (user: User) => {
      const place = await placeOf(mine.project, user)
      const { place: shown } = await see(client, user, `/project-places/${place.id}`)
      const response = await post(client, user, `/project-places/${place.id}/accept`, {
        stamp: shown.stamp,
      })
      response.assertHeader('location', `/project-places/${place.id}`)
      return { shown, flash: response.flashMessages().success as string, url: place.id }
    }
    const yes = await answer(first.user)
    assert.include(yes.flash, 'You have a place')
    mails.assertQueued(ProjectTeamNotification)
    const late = await answer(second.user)
    assert.isTrue(late.shown.isFull)
    assert.include(late.flash, 'no place yet')
    assert.deepEqual(await statuses(mine.project), ['placed', 'waiting'])
    // A second click changes nothing.
    await answer(first.user)
    assert.deepEqual(await statuses(mine.project), ['placed', 'waiting'])
    mails.assertQueuedCount(ProjectTeamNotification, 1)

    const applied = await see(client, second.user, '/applications')
    assert.equal(applied.places[0].status, 'waiting')
    const application = await see(client, second.user, `/applications/${second.application.id}`)
    assert.equal(application.place.status, 'waiting')
    const team = await see(client, mine.owner, `/employer/applications/${second.application.id}`)
    assert.deepInclude(team.projects[0], { title: 'Harbour', status: 'waiting' })
  })

  test('nobody says yes to something they have not read', async ({ assert }) => {
    const mine = await createProject()
    const [{ user, application }] = await applicants(mine.job, 1)
    await offer(mine, [{ application }])
    const place = await placeOf(mine.project, user)
    const stamp = offerStamp(place, mine.project)
    await mine.project.merge({ revision: 2 }).save()
    await assert.rejects(() => acceptPlace(user, place.id, stamp), /changed the project/)
    assert.deepEqual(await statuses(mine.project), ['offered'])
    assert.equal(await sayYes(mine.project, user), 'placed')
  })

  test('a no is final, a place can be given up', async ({ client, assert }) => {
    const mine = await createProject({ places: 1 })
    const [first, second] = await applicants(mine.job, 2)
    await offer(mine, [first, second])
    await sayYes(mine.project, first.user)
    const { mails } = mail.fake()
    const one = await placeOf(mine.project, first.user)
    const two = await placeOf(mine.project, second.user)
    await post(client, second.user, `/project-places/${two.id}/decline`)
    await post(client, first.user, `/project-places/${one.id}/leave`)
    await post(client, first.user, `/project-places/${one.id}/leave`)
    assert.deepEqual(await statuses(mine.project), ['left', 'declined'])
    mails.assertQueuedCount(ProjectTeamNotification, 1)
    const { offered, leftOut } = await offer(mine, [first, second])
    assert.deepEqual(offered, [])
    assert.lengthOf(leftOut, 2)
    await assert.rejects(() => sayYes(mine.project, second.user), /said no/)
  })

  test('places at the same time: the person sees all, a company its own', async ({
    client,
    assert,
  }) => {
    const one = await createProject()
    const other = await createProject({ places: 5 })
    const third = await createProject({}, other)
    await other.project.merge({ title: 'Otherproject' }).save()
    await third.project.merge({ title: 'Thirdproject' }).save()
    const user = await createUser()
    const here = { application: await createApplication(one.job, user) }
    const there = { application: await createApplication(other.job, user) }
    await offer(one, [here])
    await sayYes(one.project, user)
    await offer(other, [there])
    await offer(third, [there])
    const sameTime = async (project: Project) => {
      const { id } = await placeOf(project, user)
      const props = await see(client, user, `/project-places/${id}`)
      return props.place.sameTime.map((place: any) => place.company)
    }
    assert.deepEqual(await sameTime(other.project), [one.company.name])
    await sayYes(other.project, user)
    assert.lengthOf(await sameTime(third.project), 2)

    // The other company learns of its own project, and not of that of the first.
    for (const path of ['', '/people?show=everybody']) {
      const text = JSON.stringify(await see(client, other.owner, third.base + path))
      assert.include(text, 'Otherproject')
      assert.notInclude(text, one.company.name)
      const first = JSON.stringify(await see(client, one.owner, one.base + path))
      assert.notInclude(first, 'Otherproject')
    }
  })
})

test.group('Projects: the waiting list', (group) => {
  setup(group)

  /** One with a place and three who wait. */
  async function createWaiting() {
    const mine = await createProject({ places: 1 })
    const people = await applicants(mine.job, 4)
    await offer(mine, people)
    for (const { user } of people) await sayYes(mine.project, user)
    const rows = await ProjectPerson.query()
      .where('project_id', mine.project.id)
      .orderBy('candidate_id')
    return { ...mine, people, ids: rows.map((row) => row.id) }
  }

  test('a place that opens is offered by a click and not before', async ({ client, assert }) => {
    const { project, base, owner, people, ids } = await createWaiting()
    const { mails } = mail.fake()
    const next = (chosen: number[]) =>
      post(client, owner, `${base}/next`, { people: chosen, answerBy })
    await next([ids[1]])
    assert.deepEqual(await statuses(project), ['placed', 'waiting', 'waiting', 'waiting'])
    await post(client, people[0].user, `/project-places/${ids[0]}/leave`)
    mails.assertNotQueued(ProjectOfferNotification)
    assert.deepEqual(await statuses(project), ['left', 'waiting', 'waiting', 'waiting'])
    // Not the next one, or more than there are places.
    await next([ids[2]])
    await next([ids[1], ids[2]])
    mails.assertNotQueued(ProjectOfferNotification)
    await next([ids[1]])
    mails.assertQueuedCount(ProjectOfferNotification, 1)
    assert.deepEqual(await statuses(project), ['left', 'offered', 'waiting', 'waiting'])
    // The place is asked for, so nobody else gets it from the list.
    await next([ids[2]])
    mails.assertQueuedCount(ProjectOfferNotification, 1)
  })

  test('from the list and too late again: back to the old spot', async ({ client, assert }) => {
    const { project, base, owner, people, ids, ...mine } = await createWaiting()
    await post(client, people[0].user, `/project-places/${ids[0]}/leave`)
    await offerNext(project, owner, [ids[1]], { answerBy })
    const [passing] = await applicants(mine.job, 1)
    await offer({ project, base, owner, ...mine }, [passing])
    await sayYes(project, passing.user)
    assert.equal(await sayYes(project, people[1].user), 'waiting')
    const { waiting } = await see(client, owner, base)
    assert.deepEqual(
      waiting.map((person: { id: number }) => person.id),
      ids.slice(1)
    )
  })

  test('another order needs a reason that the team can read', async ({ client, assert }) => {
    const { base, owner, people, ids } = await createWaiting()
    const move = (body: object) => post(client, owner, `${base}/people/${ids[3]}/position`, body)
    const order = async () => {
      const { waiting } = await see(client, owner, base)
      return waiting.map((person: { id: number }) => person.id)
    }
    await move({ position: 1 })
    assert.deepEqual(await order(), [ids[1], ids[2], ids[3]])
    await move({ position: 1, reason: 'Can start right away' })
    assert.deepEqual(await order(), [ids[3], ids[1], ids[2]])
    const { moves } = await see(client, owner, base)
    assert.deepInclude(moves[0], {
      name: 'Applicant 4',
      from: 3,
      to: 1,
      reason: 'Can start right away',
      by: owner.fullName,
    })
    // The people themselves do not read it.
    const page = await see(client, people[3].user, `/project-places/${ids[3]}`)
    assert.notInclude(JSON.stringify(page), 'Can start')
    const audit = await AuditLog.query().where('action', 'project.reorder').firstOrFail()
    assert.notInclude(JSON.stringify(audit.meta), 'Can start')
  })

  test('taken out with a reason that they read, by email without it', async ({
    client,
    assert,
  }) => {
    const { project, base, owner, people, ids } = await createWaiting()
    const { mails } = mail.fake()
    await post(client, owner, `${base}/take-out`, { people: [ids[0], ids[1]] })
    assert.deepEqual(await statuses(project), ['placed', 'waiting', 'waiting', 'waiting'])
    await post(client, owner, `${base}/take-out`, {
      people: [ids[0], ids[1]],
      reason: 'The harbour is smaller now',
    })
    assert.deepEqual(await statuses(project), ['removed', 'removed', 'waiting', 'waiting'])
    mails.assertQueuedCount(ProjectNewsNotification, 2)
    const { place } = await see(client, people[0].user, `/project-places/${ids[0]}`)
    assert.equal(place.reason, 'The harbour is smaller now')
  })
})

test.group('Projects: what happens around them', (group) => {
  setup(group)

  /** One with a place, one who waits and one with an offer. */
  async function createThree() {
    const mine = await createProject({ places: 1 })
    const people = await applicants(mine.job, 3)
    await offer(mine, people)
    await sayYes(mine.project, people[0].user)
    await sayYes(mine.project, people[1].user)
    return { ...mine, people }
  }

  test('withdrawing the application', async ({ client, assert }) => {
    const { project, people } = await createThree()
    for (const { user, application } of people) {
      await post(client, user, `/applications/${application.id}/withdraw`)
    }
    assert.deepEqual(await statuses(project), ['placed', 'left', 'ended'])
  })

  test('a rejection, and being hired', async ({ assert }) => {
    const { project, people, owner, company } = await createThree()
    for (const { application } of people) {
      await moveApplication(application, 'rejected', owner, company)
    }
    assert.deepEqual(await statuses(project), ['placed', 'removed', 'removed'])
    const other = await createThree()
    for (const { application } of other.people) {
      await moveApplication(application, 'offer', other.owner, other.company)
      await moveApplication(application, 'hired', other.owner, other.company)
    }
    assert.deepEqual(await statuses(other.project), ['placed', 'waiting', 'offered'])
  })

  test('a deleted account leaves nothing but an open place', async ({ client, assert }) => {
    const { project, people, base, owner } = await createThree()
    const { mails } = mail.fake()
    for (const { user } of people) await deleteAccount(user)
    assert.deepEqual(await statuses(project), [])
    const events = await ProjectEvent.all()
    assert.deepEqual(
      events.map(({ kind, personId, actorId }) => [kind, personId, actorId]),
      [['deleted', null, null]]
    )
    mails.assertQueuedCount(ProjectTeamNotification, 1)
    const page = await see(client, owner, base)
    assert.equal(page.deletedAccounts, 1)
    assert.notInclude(JSON.stringify(page), 'Applicant')
  })

  test('the last of the company goes: whoever waits is told', async ({ assert }) => {
    const { project, owner, company } = await createThree()
    const colleague = await addMember(company)
    await CompanyMember.query().where('user_id', colleague.id).update({ role: 'owner' })
    const { mails } = mail.fake()
    await deleteAccount(owner)
    assert.deepEqual(await statuses(project), ['placed', 'waiting', 'offered'])
    await deleteAccount(colleague)
    assert.deepEqual(await statuses(project), ['placed', 'removed', 'removed'])
    mails.assertQueuedCount(ProjectNewsNotification, 2)
  })

  test('emails that make no sense any more are not sent', async ({ assert }) => {
    mail.restore()
    const mine = await createProject()
    const [stays, leaves] = await applicants(mine.job, 2)
    await db.from('background_jobs').delete()
    await offer(mine, [stays, leaves])
    const place = await placeOf(mine.project, leaves.user)
    await place.merge({ status: 'declined' }).save()
    const { mails } = mail.fake()
    await drainJobs()
    mails.assertSentCount(ProjectOfferNotification, 1)
    const [sent] = mails.sent()
    const text = JSON.stringify(sent.message.toJSON())
    assert.include(text, stays.user.email)
    assert.include(text, 'not a contract')
    assert.include(text, 'waiting list')
    // What the company wrote is only on the page.
    assert.notInclude(text, 'booking system')
  })
})

/** These commit, because requests at once need connections of their own. */
test.group('Projects: at the same time', (group) => {
  const companies: Company[] = []
  const users: User[] = []
  group.each.setup(async () => {
    await limiter.clear()
    mail.fake()
    return async () => {
      mail.restore()
      for (const company of companies.splice(0)) await company.delete()
      for (const user of users.splice(0)) await user.delete()
    }
  })

  async function createRace(places: number, count: number) {
    const mine = await createProject({ places })
    const people = await applicants(mine.job, count)
    companies.push(mine.company)
    users.push(mine.owner, ...people.map((person) => person.user))
    return { ...mine, people }
  }

  test('the last place goes to one of those who say yes at once', async ({ client, assert }) => {
    const mine = await createRace(1, 4)
    await offer(mine, mine.people)
    const answers = await Promise.all(
      mine.people.map(async ({ user }) => {
        const place = await placeOf(mine.project, user)
        return post(client, user, `/project-places/${place.id}/accept`, { stamp: '1.1' })
      })
    )
    const told = answers.map((answer) => answer.flashMessages().success as string)
    assert.lengthOf(
      told.filter((text) => text.startsWith('You have a place')),
      1
    )
    assert.lengthOf(
      told.filter((text) => text.startsWith('You have no place yet')),
      3
    )
    const now = await counts(mine.project)
    assert.equal(now('placed'), 1)
    assert.equal(now('waiting'), 3)
    const list = await ProjectPerson.query()
      .where('project_id', mine.project.id)
      .where('status', 'waiting')
    assert.sameMembers(
      list.map((row) => row.position),
      [1, 2, 3]
    )
  })

  test('two of the team offer to the same people: one offer each', async ({ client, assert }) => {
    const mine = await createRace(5, 5)
    const colleague = await addMember(mine.company)
    users.push(colleague)
    const { mails } = mail.fake()
    const responses = await Promise.all(
      [mine.owner, colleague, mine.owner].map((member) =>
        post(client, member, `${mine.base}/offers`, {
          applications: mine.people.map((person) => person.application.id),
          answerBy,
        })
      )
    )
    const sizes = responses.map((response) => response.body().offered.length)
    assert.sameMembers(sizes, [5, 0, 0])
    mails.assertQueuedCount(ProjectOfferNotification, 5)
  })

  test('answers, withdrawals and closing at once end in one state', async ({ client, assert }) => {
    const mine = await createRace(2, 5)
    await offer(mine, mine.people)
    await Promise.all([
      ...mine.people.map(async ({ user }) => {
        const place = await placeOf(mine.project, user)
        return post(client, user, `/project-places/${place.id}/accept`, { stamp: '1.1' })
      }),
      ...mine.people.map(({ user, application }) =>
        post(client, user, `/applications/${application.id}/withdraw`)
      ),
      closeProject(mine.project, mine.owner),
    ])
    const now = await counts(mine.project)
    assert.isAtMost(now('placed'), 2)
    assert.equal(now('offered') + now('waiting'), 0)
  })
})
