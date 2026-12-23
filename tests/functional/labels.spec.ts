import { readFile, readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { test } from '@japa/runner'
import type { ApiClient, ApiResponse } from '@japa/api-client'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type Application from '#models/application'
import AuditLog from '#models/audit_log'
import CandidateProfile from '#models/candidate_profile'
import type Company from '#models/company'
import CompanyLabel from '#models/company_label'
import CompanyMember from '#models/company_member'
import ContactRequest from '#models/contact_request'
import type Job from '#models/job'
import User from '#models/user'
import Webhook from '#models/webhook'
import { LABEL_LIMITS, labelKey } from '#domain/labels'
import { CHOSEN_EVENT_KEYS } from '#domain/public_api'
import { deleteAccount } from '#services/account_deletion'
import { mergeLabels, putLabel } from '#services/label_service'
import { issueToken } from '#services/public_api/tokens'
import { addSkill } from '#services/profile_service'
import { setCompanyHidden, switchOff, switchOn } from '#services/talent_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  removeCommitted,
} from '#tests/helpers'

const team = (company: Company) => ({
  company,
  membership: { id: null, reach: 'company' as const, may: () => true },
})

const send = (
  client: ApiClient,
  method: 'post' | 'put' | 'delete',
  url: string,
  user: User,
  body: object = {}
) => client[method](url).json(body).withCsrfToken().loginAs(user).redirects(0)

async function props(client: ApiClient, url: string, user: User) {
  const response = await client.get(url).withInertia().loginAs(user)
  response.assertStatus(200)
  return response.inertiaProps as any
}

/** One of the props of a page. */
async function prop(client: ApiClient, url: string, user: User, name: string) {
  const page = await props(client, url, user)
  return page[name]
}

async function applicant(job: Job, name: string, status: Application['status'] = 'new') {
  return createApplication(job, await createUser({ fullName: name }), status)
}

/** Puts a label on applications directly. */
async function label(company: Company, by: User, name: string, ...people: Application[]) {
  const put = await putLabel(team(company), by, name, { applications: people.map(({ id }) => id) })
  return put.label
}

/** Somebody from the pool who said yes to a talk. */
async function contact(job: Job, name: string, status: ContactRequest['status'] = 'accepted') {
  const user = await createUser({ fullName: name })
  await CandidateProfile.create({ userId: user.id, headline: 'Welder' })
  await addSkill(user.id, { name: 'Welding', years: 4 })
  await switchOn(user)
  const yes = status === 'accepted'
  const request = await ContactRequest.create({
    candidateId: user.id,
    companyId: job.companyId,
    jobId: job.id,
    kind: 'talk',
    message: 'Would you like to talk?',
    status,
    answeredAt: yes ? DateTime.now() : null,
    expiresAt: DateTime.now().plus({ days: 10 }),
    sharedName: yes ? name : null,
    sharedEmail: yes ? user.email : null,
  })
  return { user, request }
}

/** With two adverts, the first of which is given to the hiring manager. */
async function staffed() {
  const { company, owner } = await createCompany({ name: 'Harbour' })
  const recruiter = await addMember(company)
  const manager = await addMember(company, 'hiring_manager')
  const interviewer = await addMember(company, 'interviewer')
  const job = await createJob(company, { title: 'Shown advert' })
  const other = await createJob(company, { title: 'Hidden advert' })
  const { id } = await CompanyMember.findByOrFail('user_id', manager.id)
  await db.table('company_member_adverts').insert({ member_id: id, job_id: job.id })
  return { company, owner, recruiter, manager, interviewer, job, other }
}

const names = (labels: Array<{ name: string }>) => labels.map(({ name }) => name)
/** What stands at the field with the name. */
const problem = (response: ApiResponse) => String(response.flashMessage('errorsBag')?.name)

const labelled = () => db.from('labelled_people')

test.group('Labels on applicants', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('are made by putting them on, and shown with who did it', async ({ client, assert }) => {
    const { owner, manager, job } = await staffed()
    const application = await applicant(job, 'Maria Lopez')
    const url = `/employer/applications/${application.id}`
    for (const name of [' To call  in spring', 'Java', 'java ', 'JAVA']) {
      const response = await send(client, 'post', `${url}/labels`, manager, { name })
      response.assertStatus(302)
    }
    const page = await props(client, url, owner)
    assert.deepEqual(names(page.labels.on), ['Java', 'To call in spring'])
    assert.equal(page.labels.on[0].by, manager.fullName)
    const list = await props(client, `/employer/jobs/${job.id}/applicants`, owner)
    assert.deepEqual(names(list.applications[0].labels), ['Java', 'To call in spring'])
    assert.isTrue(list.applications[0].canHaveLabels)

    const [java] = page.labels.on
    const off = await send(client, 'delete', `${url}/labels/${java.id}`, manager)
    off.assertStatus(302)
    const after = await props(client, url, owner)
    assert.deepEqual(names(after.labels.on), ['To call in spring'])
    // The label is still there for the next one.
    assert.deepEqual(after.labels.suggestions, ['Java', 'To call in spring'])
  })

  test('a name that is empty or too long is refused', async ({ client, assert }) => {
    const { owner, job } = await staffed()
    const { id } = await applicant(job, 'Maria Lopez')
    for (const name of ['', '   ', '...', 'x'.repeat(41), undefined]) {
      const response = await client
        .post(`/employer/applications/${id}/labels`)
        .json({ name })
        .accept('json')
        .withCsrfToken()
        .loginAs(owner)
      response.assertStatus(422)
    }
    assert.lengthOf(await CompanyLabel.all(), 0)
  })

  test('there is a limit, and labels that exist go on working', async ({ client, assert }) => {
    const { owner, manager, company, job } = await staffed()
    const { id } = await applicant(job, 'Maria Lopez')
    await CompanyLabel.createMany(
      Array.from({ length: LABEL_LIMITS.perCompany }, (_, index) => ({
        companyId: company.id,
        name: `Label ${index}`,
        key: labelKey(`Label ${index}`),
      }))
    )
    const url = `/employer/applications/${id}/labels`
    const refused = await send(client, 'post', url, owner, { name: 'One more' })
    assert.equal(
      problem(refused),
      'Your company has 30 labels, which is the most. Use one of them, or delete or merge some first.'
    )
    const other = await send(client, 'post', url, manager, { name: 'One more' })
    assert.match(problem(other), /^No more labels can be made[^\d]*$/)
    await send(client, 'post', url, owner, { name: 'label 7' })
    assert.lengthOf(await labelled(), 1)
    assert.lengthOf(await CompanyLabel.all(), LABEL_LIMITS.perCompany)
  })

  test('another company neither sees nor uses them', async ({ client, assert }) => {
    const { owner, company, job } = await staffed()
    const application = await applicant(job, 'Maria Lopez')
    const mine = await label(company, owner, 'Java', application)

    const other = await createCompany()
    const theirJob = await createJob(other.company)
    const theirs = await applicant(theirJob, 'Tom Berg')
    const url = `/employer/applications/${theirs.id}/labels`
    await send(client, 'post', url, other.owner, { name: 'java' })
    const list = await props(client, '/employer/labels', other.owner)
    assert.deepEqual(names(list.labels), ['java'])
    assert.notEqual(list.labels[0].id, mine.id)

    for (const [method, path, body] of [
      ['put', `/employer/labels/${mine.id}`, { name: 'Mine' }],
      ['post', `/employer/labels/${mine.id}/merge`, { into: list.labels[0].id }],
      ['delete', `/employer/labels/${mine.id}`, {}],
      ['post', `/employer/applications/${application.id}/labels`, { name: 'x' }],
      ['delete', `/employer/applications/${application.id}/labels/${mine.id}`, {}],
      ['post', `/employer/jobs/${job.id}/applicants/labels`, { name: 'x', people: [1] }],
    ] as const) {
      const response = await send(client, method, path, other.owner, body)
      response.assertStatus(404)
    }
    const page = await client.get(`/employer/labels/${mine.id}`).loginAs(other.owner)
    page.assertStatus(404)
    const filtered = await props(
      client,
      `/employer/jobs/${theirJob.id}/applicants?label=${mine.id}`,
      other.owner
    )
    assert.isTrue(filtered.labels.gone)
    assert.isEmpty(filtered.applications)

    // Merging into a label of somebody else.
    const into = await send(
      client,
      'post',
      `/employer/labels/${list.labels[0].id}/merge`,
      other.owner,
      {
        into: mine.id,
      }
    )
    into.assertFlashMessage('error', 'That label is not there any more.')
    assert.lengthOf(await labelled(), 2)
  })
})

test.group('Several applicants in one step', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('get a label and lose it again', async ({ client, assert }) => {
    const { manager, company, owner, job, other } = await staffed()
    const people = await Promise.all(['Ana', 'Ben', 'Cem'].map((name) => applicant(job, name)))
    const gone = await applicant(job, 'Dora', 'withdrawn')
    const elsewhere = await applicant(other, 'Emil')
    await label(company, owner, 'Java', people[0])
    const url = `/employer/jobs/${job.id}/applicants/labels`

    const put = await send(client, 'post', url, manager, {
      name: 'java',
      people: [people[0].id, people[1].id, gone.id, elsewhere.id],
    })
    put.assertFlashMessage(
      'success',
      '2 applicants have the label "Java" now. 2 could not get it: withdrawn applications have no labels.'
    )
    const has = async () => {
      const rows = await labelled()
      return rows.map((row) => row.application_id)
    }
    assert.sameMembers(await has(), [people[0].id, people[1].id])

    const off = await send(client, 'post', url, manager, {
      name: 'JAVA',
      off: true,
      people: people.map(({ id }) => id),
    })
    off.assertFlashMessage('success', '"Java" is taken off 2 applicants.')
    assert.isEmpty(await has())
    const again = await send(client, 'post', url, manager, {
      name: 'java',
      off: true,
      people: [people[0].id],
    })
    again.assertFlashMessage('error', 'None of them has the label "java".')

    const nobody = await send(client, 'post', url, manager, { name: 'New', people: [gone.id] })
    nobody.assertFlashMessage('error', 'This person cannot have a label any more.')
    assert.isNull(await CompanyLabel.findBy('key', 'new'))
  })
})

test.group('The filter in the list of applicants', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('goes with stage, name, sorting, availability, pages and the file', async ({
    client,
    assert,
  }) => {
    const { owner, company, job } = await staffed()
    const people: Application[] = []
    for (let index = 0; index < 60; index += 1) {
      people.push(await applicant(job, `Person ${index}`, index % 2 ? 'interview' : 'new'))
    }
    // 55 of them, on two pages.
    const has = people.slice(0, 55)
    for (let from = 0; from < 55; from += 50) {
      await label(company, owner, 'Strong', ...has.slice(from, from + 50))
    }
    await has[1].merge({ preferences: { availableFrom: null, hoursPerWeek: 10 } as never }).save()
    const { id } = await CompanyLabel.findByOrFail('key', 'strong')
    const list = async (query: string) => {
      const page = await props(client, `/employer/jobs/${job.id}/applicants?${query}`, owner)
      return { page, ids: page.applications.map((row: { id: number }) => row.id) as number[] }
    }

    for (const sort of ['newest', 'rating', 'match']) {
      const first = await list(`label=${id}&sort=${sort}`)
      const second = await list(`label=${id}&sort=${sort}&page=2`)
      assert.equal(first.page.labels.filter, id)
      assert.equal(first.page.meta.lastPage, 2, sort)
      assert.sameMembers(
        [...first.ids, ...second.ids],
        has.map((row) => row.id),
        sort
      )
    }
    const staged = await list(`label=${id}&stage=interview&sort=match`)
    assert.lengthOf(staged.ids, 27)
    const named = await list(`label=${id}&q=person+5`)
    // 5 and 50 to 54, not 55 to 59.
    assert.lengthOf(named.ids, 6)
    const free = await list(`label=${id}&min_hours=30&stage=interview`)
    assert.lengthOf(free.ids, 26)
    assert.equal(free.page.availability.leftOut, 1)

    const lines = async (query: string) => {
      const file = await client
        .get(`/employer/jobs/${job.id}/applicants.csv?${query}`)
        .loginAs(owner)
      file.assertStatus(200)
      assert.notInclude(file.text(), 'Strong')
      return file.text().trim().split('\n').length - 1
    }
    assert.equal(await lines(''), 60)
    assert.equal(await lines(`label=${id}`), 55)
    assert.equal(await lines(`label=${id}&stage=interview&min_hours=30`), 26)
  })

  test('a label that is gone shows nobody and says so', async ({ client, assert }) => {
    const { owner, company, job } = await staffed()
    await applicant(job, 'Maria Lopez')
    const { id } = await label(company, owner, 'Java', await applicant(job, 'Tom Berg'))
    await send(client, 'delete', `/employer/labels/${id}`, owner)
    // Numbers no id can be are not found either, instead of an error of the database.
    const person = await applicant(job, 'Ana Diaz')
    const off = `/employer/applications/${person.id}/labels/99999999999`
    const taken = await send(client, 'delete', off, owner)
    taken.assertStatus(302)
    await person.delete()
    for (const value of [id, 'java', -1, '1e30', '']) {
      const page = await props(client, `/employer/jobs/${job.id}/applicants?label=${value}`, owner)
      assert.equal(page.labels.gone, value !== '')
      assert.lengthOf(page.applications, value === '' ? 2 : 0)
    }
  })
})

test.group('Everybody with a label', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('across adverts, with stage, advert, filters and pages', async ({ client, assert }) => {
    const { owner, company, job, other } = await staffed()
    const { request } = await contact(other, 'Pia Pool')
    const all: Application[] = []
    for (let index = 0; index < 52; index += 1) {
      all.push(await applicant(index % 2 ? job : other, `Person ${index}`, 'reviewing'))
    }
    await label(company, owner, 'Spring', ...all.slice(0, 26))
    const { id } = await label(company, owner, 'Spring', ...all.slice(26))
    const url = `/employer/contact-requests/${request.id}/labels`
    await send(client, 'post', url, owner, { name: 'spring' })
    await label(company, owner, 'Other', all[0])

    const page = await props(client, `/employer/labels/${id}`, owner)
    assert.equal(page.total, 53)
    assert.equal(page.meta.lastPage, 2)
    assert.lengthOf(page.people, 50)
    assert.deepInclude(page.people[0], { name: 'Pia Pool', stage: null, contactId: request.id })
    assert.equal(page.people[0].email, request.sharedEmail)
    assert.equal(page.people[0].job.title, 'Hidden advert')
    assert.deepEqual(names(page.adverts.map((row: any) => ({ name: row.title }))), [
      'Hidden advert',
      'Shown advert',
    ])
    const second = await props(client, `/employer/labels/${id}?page=2`, owner)
    assert.lengthOf(second.people, 3)

    const count = (query: string) => prop(client, `/employer/labels/${id}?${query}`, owner, 'total')
    assert.equal(await count(`advert=${job.id}`), 26)
    assert.equal(await count('stage=reviewing'), 52)
    assert.equal(await count('stage=contact'), 1)
    assert.equal(await count(`stage=contact&advert=${job.id}`), 0)
    assert.equal(await count('stage=hired'), 0)
    const list = await props(client, '/employer/labels', owner)
    assert.deepEqual(
      list.labels.map(({ name, people }: any) => [name, people]),
      [
        ['Other', 1],
        ['Spring', 53],
      ]
    )
  })

  test('nobody who has no name for the company gets a label', async ({ client, assert }) => {
    const { owner, job } = await staffed()
    for (const status of ['pending', 'declined', 'ended'] as const) {
      const { request } = await contact(job, `Secret ${status}`, status)
      const url = `/employer/contact-requests/${request.id}/labels`
      const put = await send(client, 'post', url, owner, { name: 'Java' })
      put.assertStatus(404)
    }
    const page = await props(client, '/employer/contact-requests', owner)
    assert.deepEqual(page.labels, {})
    // A yes to an invitation is an application, which has its own labels.
    const { request, user } = await contact(job, 'Ina Invited')
    const application = await createApplication(job, user)
    await request.merge({ kind: 'apply', applicationId: application.id }).save()
    const url = `/employer/contact-requests/${request.id}/labels`
    const put = await send(client, 'post', url, owner, { name: 'Java' })
    put.assertStatus(404)
  })

  test('a contact is gone at once after leaving the pool or hiding', async ({ client, assert }) => {
    const { owner, manager, job } = await staffed()
    const leaving = await contact(job, 'Lea Leaving')
    const hiding = await contact(job, 'Hugo Hiding')
    const staying = await contact(job, 'Sam Staying')
    const elsewhere = await createCompany({ name: 'Elsewhere' })
    const theirJob = await createJob(elsewhere.company)
    const known = await ContactRequest.create({
      ...hiding.request.$attributes,
      id: undefined,
      companyId: elsewhere.company.id,
      jobId: theirJob.id,
    })
    for (const { request } of [leaving, hiding, staying]) {
      const url = `/employer/contact-requests/${request.id}/labels`
      await send(client, 'post', url, manager, { name: 'Spring' })
    }
    await send(client, 'post', `/employer/contact-requests/${known.id}/labels`, elsewhere.owner, {
      name: 'Theirs',
    })
    const { id } = await CompanyLabel.findByOrFail('key', 'spring')
    const people = async (user: User) =>
      names(await prop(client, `/employer/labels/${id}`, user, 'people'))
    assert.lengthOf(await people(owner), 3)

    // Without the hook that deletes, to see that the pages do not depend on it.
    await db
      .from('talent_profiles')
      .where('user_id', leaving.user.id)
      .update({ visible_since: null })
    for (const user of [owner, manager]) {
      assert.deepEqual(await people(user), ['Sam Staying', 'Hugo Hiding'])
      const list = await props(client, '/employer/labels', user)
      assert.equal(list.labels[0].people, 2)
      const requests = await props(client, '/employer/contact-requests', user)
      assert.notProperty(requests.labels, String(leaving.request.id))
      const url = `/employer/contact-requests/${leaving.request.id}/labels`
      const put = await send(client, 'post', url, user, { name: 'Spring' })
      put.assertStatus(404)
    }

    await switchOff(leaving.user)
    await setCompanyHidden(hiding.user, 'Harbour GmbH', true)
    assert.deepEqual(await people(owner), ['Sam Staying'])
    const rows = await labelled().orderBy('id').select('contact_request_id')
    assert.deepEqual(
      rows.map((row) => row.contact_request_id),
      [staying.request.id, known.id]
    )
    // Coming back brings no label back.
    await setCompanyHidden(hiding.user, 'Harbour GmbH', false)
    assert.deepEqual(await people(owner), ['Sam Staying'])
  })
})

test.group('Where labels end', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('withdrawing takes them off, and no new one is put on', async ({ client, assert }) => {
    const { owner, company, job } = await staffed()
    const candidate = await createUser()
    const application = await createApplication(job, candidate)
    const { id } = await label(company, owner, 'Java', application)
    await send(client, 'post', `/applications/${application.id}/withdraw`, candidate)
    await application.refresh()
    assert.equal(application.status, 'withdrawn')
    assert.lengthOf(await labelled(), 0)

    const url = `/employer/applications/${application.id}`
    const put = await send(client, 'post', `${url}/labels`, owner, { name: 'Java' })
    put.assertFlashMessage('error', 'This person cannot have a label any more.')
    assert.lengthOf(await labelled(), 0)
    assert.isNull(await prop(client, url, owner, 'labels'))
    const list = await props(client, `/employer/jobs/${job.id}/applicants`, owner)
    assert.isFalse(list.applications[0].canHaveLabels)
    assert.isEmpty(await prop(client, `/employer/labels/${id}`, owner, 'people'))
  })

  test('a rejection does not: that is what "for the next opening" is for', async ({
    client,
    assert,
  }) => {
    const { owner, company, job } = await staffed()
    const application = await applicant(job, 'Maria Lopez')
    await label(company, owner, 'Next opening', application)
    const url = `/employer/applications/${application.id}`
    await send(client, 'post', `${url}/status`, owner, { status: 'rejected' })
    const box = await prop(client, url, owner, 'labels')
    assert.deepEqual(names(box.on), ['Next opening'])
  })

  test('deleting an account removes them from applications and contacts', async ({ assert }) => {
    const { owner, company, job } = await staffed()
    const { user, request } = await contact(job, 'Pia Pool')
    const application = await createApplication(job, user)
    await putLabel(team(company), owner, 'Java', {
      applications: [application.id],
      contacts: [request.id],
    })
    const stays = await applicant(job, 'Tom Berg')
    await label(company, owner, 'Java', stays)
    assert.lengthOf(await labelled(), 3)
    await deleteAccount(user)
    const rows = await labelled()
    assert.deepEqual(
      rows.map((row) => row.application_id),
      [stays.id]
    )
    await application.refresh()
    assert.isNotNull(application.anonymisedAt)
  })

  test('they stay when a colleague deletes the account, without the name', async ({
    client,
    assert,
  }) => {
    const { owner, recruiter, company, job } = await staffed()
    const application = await applicant(job, 'Maria Lopez')
    await label(company, recruiter, 'Java', application)
    await deleteAccount(recruiter)
    const page = await props(client, `/employer/applications/${application.id}`, owner)
    assert.isNull(page.labels.on[0].by)
  })
})

test.group('Keeping labels in order', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('renaming, also to another way of writing it', async ({ client, assert }) => {
    const { owner, recruiter, company, job } = await staffed()
    const { id } = await label(company, owner, 'java', await applicant(job, 'Maria Lopez'))
    await label(company, owner, 'Rust', await applicant(job, 'Tom Berg'))
    await send(client, 'put', `/employer/labels/${id}`, recruiter, { name: ' Java ' })
    const taken = await send(client, 'put', `/employer/labels/${id}`, recruiter, { name: 'RUST' })
    assert.equal(problem(taken), 'There is a label "Rust" already. Merge the two instead.')
    const row = await CompanyLabel.findOrFail(id)
    assert.equal(row.name, 'Java')
  })

  test('merging leaves everybody one label', async ({ client, assert }) => {
    const { owner, company, job, other } = await staffed()
    const both = await applicant(job, 'Both')
    const first = await applicant(other, 'First')
    const second = await applicant(job, 'Second')
    const { request } = await contact(job, 'Pia Pool')
    const from = await label(company, owner, 'JVM', both, first)
    const into = await label(company, owner, 'Java', both, second)
    await putLabel(team(company), owner, 'JVM', { applications: [], contacts: [request.id] })
    await putLabel(team(company), owner, 'Java', { applications: [], contacts: [request.id] })

    const self = await send(client, 'post', `/employer/labels/${into.id}/merge`, owner, {
      into: into.id,
    })
    self.assertFlashMessage('error', 'Choose another label to merge this one with.')
    await send(client, 'post', `/employer/labels/${from.id}/merge`, owner, { into: into.id })
    assert.isNull(await CompanyLabel.find(from.id))
    const rows = await labelled()
    assert.lengthOf(rows, 4)
    assert.isTrue(rows.every((row) => row.label_id === into.id))
    assert.sameMembers(
      rows.map((row) => row.application_id),
      [both.id, first.id, second.id, null]
    )
  })

  test('only for owners and recruiters', async ({ client, assert }) => {
    const { owner, recruiter, manager, interviewer, company, job } = await staffed()
    const { id } = await label(company, owner, 'Java', await applicant(job, 'Maria Lopez'))
    const target = await label(company, owner, 'JVM', await applicant(job, 'Tom Berg'))
    for (const user of [manager, interviewer]) {
      for (const [method, path, body] of [
        ['put', '', { name: 'Mine' }],
        ['post', '/merge', { into: target.id }],
        ['delete', '', {}],
      ] as const) {
        const refused = await send(client, method, `/employer/labels/${id}${path}`, user, body)
        refused.assertStatus(403)
      }
    }
    await send(client, 'delete', `/employer/labels/${id}`, recruiter)
    assert.isNull(await CompanyLabel.find(id))
    assert.lengthOf(await labelled(), 1)
  })

  test('the log has the names of labels and nothing about who has one', async ({
    client,
    assert,
  }) => {
    const { owner, manager, job } = await staffed()
    const people = [await applicant(job, 'Maria Lopez'), await applicant(job, 'Tom Berg')]
    const url = `/employer/applications/${people[0].id}/labels`
    await send(client, 'post', url, manager, { name: 'java' })
    await send(client, 'post', url, manager, { name: 'JVM' })
    await send(client, 'post', `/employer/jobs/${job.id}/applicants/labels`, manager, {
      name: 'Java',
      people: people.map(({ id }) => id),
    })
    const [java, jvm] = await CompanyLabel.query().orderBy('key')
    await send(client, 'delete', `${url}/${jvm.id}`, manager)
    await send(client, 'put', `/employer/labels/${java.id}`, owner, { name: 'Java' })
    await send(client, 'post', `/employer/labels/${jvm.id}/merge`, owner, { into: java.id })
    await send(client, 'delete', `/employer/labels/${java.id}`, owner)

    const log = await AuditLog.query().orderBy('id')
    assert.deepEqual(
      log.map(({ action, subjectType, meta }) => [action, subjectType, meta]),
      [
        ['label.create', 'label', { name: 'java' }],
        ['label.create', 'label', { name: 'JVM' }],
        ['label.rename', 'label', { from: 'java', to: 'Java' }],
        ['label.merge', 'label', { from: 'JVM', into: 'Java' }],
        ['label.delete', 'label', { name: 'Java' }],
      ]
    )
    // A label may be about applicants a hiring manager does not see.
    const activity = await props(client, '/employer/activity', manager)
    assert.isEmpty(activity.entries)
    const whole = await props(client, '/employer/activity', owner)
    assert.lengthOf(whole.entries, 5)
  })
})

test.group('What the roles see', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('a hiring manager notices nothing of labels on others', async ({ client, assert }) => {
    const { owner, manager, company, job, other } = await staffed()
    const shown = await applicant(job, 'Shown Person')
    const spring = await label(company, owner, 'Spring', shown)
    const { request } = await contact(job, 'Shown Contact')
    const urls = [
      // First, because the download further down is written into it.
      '/employer/activity',
      '/employer/labels',
      `/employer/labels/${spring.id}`,
      `/employer/labels/${spring.id}?stage=contact`,
      `/employer/jobs/${job.id}/applicants`,
      `/employer/jobs/${job.id}/applicants?label=${spring.id}`,
      `/employer/jobs/${job.id}/applicants.csv?label=${spring.id}`,
      `/employer/applications/${shown.id}`,
      '/employer/contact-requests',
      '/employer',
    ]
    const look = async () => {
      const seen: Record<string, string> = {}
      for (const url of urls) {
        const response = await client.get(url).withInertia().loginAs(manager)
        response.assertStatus(200)
        seen[url] = response.text().replaceAll(/signature=[^"&]*/g, '')
      }
      await AuditLog.query().where('action', 'application.export').delete()
      return seen
    }
    const before = await look()

    const three = await Promise.all(
      ['A', 'B', 'C'].map((name) => applicant(other, `Hidden ${name}`))
    )
    const secret = await contact(other, 'Hidden Contact')
    await putLabel(team(company), owner, 'Spring', {
      applications: three.map(({ id }) => id),
      contacts: [secret.request.id],
    })
    const hidden = await label(company, owner, 'Hidden label', ...three)
    const unused = await label(company, owner, 'Hidden and unused', three[0])
    await db.from('labelled_people').where('label_id', unused.id).delete()
    assert.deepEqual(await look(), before)
    const known = await props(client, '/employer/labels', manager)
    assert.deepEqual(
      known.labels.map(({ name, people }: any) => [name, people]),
      [['Spring', 1]]
    )
    const whole = await props(client, '/employer/labels', owner)
    assert.deepEqual(
      whole.labels.map(({ name, people }: any) => [name, people]),
      [
        ['Hidden and unused', 0],
        ['Hidden label', 3],
        ['Spring', 5],
      ]
    )

    // Asking for it directly is like asking for one that never was.
    for (const { id } of [hidden, unused, { id: 999_999 }]) {
      const page = await client.get(`/employer/labels/${id}`).loginAs(manager)
      page.assertStatus(404)
      const list = await props(client, `/employer/jobs/${job.id}/applicants?label=${id}`, manager)
      assert.deepEqual(list.labels, {
        filter: null,
        gone: true,
        here: [{ id: spring.id, name: 'Spring' }],
        suggestions: ['Spring'],
      })
      assert.isEmpty(list.applications)
    }
    const filtered = await props(
      client,
      `/employer/labels/${spring.id}?advert=${other.id}`,
      manager
    )
    assert.equal(filtered.total, 0)
    const off = (name: string) =>
      send(client, 'post', `/employer/jobs/${job.id}/applicants/labels`, manager, {
        name,
        off: true,
        people: [shown.id, three[0].id],
      })
    const guessed = await off('hidden LABEL')
    guessed.assertFlashMessage('error', 'None of them has the label "hidden LABEL".')

    // Nor can they change anybody else's.
    for (const [method, path] of [
      ['post', `/employer/applications/${three[0].id}/labels`],
      ['delete', `/employer/applications/${three[0].id}/labels/${hidden.id}`],
      ['post', `/employer/contact-requests/${secret.request.id}/labels`],
      ['delete', `/employer/contact-requests/${secret.request.id}/labels/${spring.id}`],
      ['post', `/employer/jobs/${other.id}/applicants/labels`],
    ] as const) {
      const response = await send(client, method, path, manager, { name: 'x', people: [1] })
      response.assertStatus(404)
    }
    assert.lengthOf(await labelled(), 8)

    // Their own work, on their own people.
    const url = `/employer/contact-requests/${request.id}/labels`
    await send(client, 'post', url, manager, { name: 'spring' })
    const page = await props(client, `/employer/labels/${spring.id}`, manager)
    assert.deepEqual(names(page.people), ['Shown Contact', 'Shown Person'])
  })

  test('an interviewer sees no labels at all', async ({ client, assert }) => {
    const { owner, interviewer, company, job } = await staffed()
    const application = await applicant(job, 'Maria Lopez')
    const { id } = await CompanyMember.findByOrFail('user_id', interviewer.id)
    await db
      .table('company_member_applicants')
      .insert({ member_id: id, application_id: application.id })
    const url = `/employer/applications/${application.id}`
    const look = async () => [
      JSON.stringify(await props(client, url, interviewer)),
      JSON.stringify(await props(client, '/employer', interviewer)),
    ]
    const before = await look()
    const secret = await label(company, owner, 'Not convincing', application)
    assert.deepEqual(await look(), before)
    assert.notInclude(before[0], '"labels"')
    for (const path of [
      '/employer/labels',
      `/employer/labels/${secret.id}`,
      `/employer/jobs/${job.id}/applicants?label=${secret.id}`,
    ]) {
      const response = await client.get(path).loginAs(interviewer)
      response.assertStatus(403)
    }
    const put = await send(client, 'post', `${url}/labels`, interviewer, { name: 'Good' })
    put.assertStatus(403)
    const off = await send(client, 'delete', `${url}/labels/${secret.id}`, interviewer)
    off.assertStatus(403)
  })
})

test.group('Labels stay in the company', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('the candidate, the API and webhooks get none', async ({ client, assert }) => {
    const { owner, company, job } = await staffed()
    const candidate = await createUser()
    const application = await createApplication(job, candidate)
    await application.merge({ fetchable: true }).save()
    await Webhook.create({
      companyId: company.id,
      url: 'https://hooks.example.com/in',
      events: CHOSEN_EVENT_KEYS,
      secret: 'never opened here',
    })
    const waiting = async () => [
      await db.from('background_jobs').count('* as total'),
      await db.from('webhook_deliveries').count('* as total'),
      await db.from('notifications').count('* as total'),
    ]
    const before = await waiting()
    await label(company, owner, 'Not convincing', application)
    assert.deepEqual(await waiting(), before)

    for (const url of [`/applications/${application.id}`, '/applications']) {
      const response = await client.get(url).withInertia().loginAs(candidate)
      response.assertStatus(200)
      assert.notInclude(response.text(), 'Not convincing')
    }
    const { token } = await issueToken(company, owner, {
      name: 'HR',
      scopes: ['applications:read'],
      expiresAt: null,
    })
    for (const url of ['/api/v1/applications', `/api/v1/applications/${application.id}`]) {
      const response = await client.get(url).header('authorization', `Bearer ${token}`)
      response.assertStatus(200)
      assert.include(response.text(), candidate.fullName)
      assert.notInclude(response.text(), 'Not convincing')
      assert.notInclude(response.text(), 'label')
    }
  })

  /** A prompt, an export or a message that begins to read labels has to be added here. */
  test('only these files read them', async ({ assert }) => {
    const root = app.makePath('app')
    const entries = await readdir(root, { recursive: true, withFileTypes: true })
    const found: string[] = []
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.ts')) continue
      const path = join(entry.parentPath, entry.name)
      const text = await readFile(path, 'utf8')
      if (/labelled_people|company_label|label_(service|presenter|removal)/.test(text)) {
        found.push(relative(root, path))
      }
    }
    assert.sameMembers(found, [
      'models/company_label.ts',
      'services/label_service.ts',
      'services/label_removal.ts',
      'presenters/label_presenter.ts',
      'controllers/employer/labels_controller.ts',
      'controllers/employer/labelled_controller.ts',
      'controllers/employer/applicants_controller.ts',
      'controllers/employer/contact_requests_controller.ts',
      // These only delete.
      'services/account_deletion.ts',
      'services/talent_service.ts',
      'controllers/candidate/applications_controller.ts',
    ])
  })
})

/** With real connections, so that two people can work at the same moment. */
test.group('Labels at the same moment', (group) => {
  const companies: Company[] = []
  const users: User[] = []
  group.each.teardown(() => removeCommitted(companies, users))

  async function company() {
    const { company: created, owner } = await createCompany()
    companies.push(created)
    users.push(owner)
    return { company: created, owner, job: await createJob(created) }
  }
  async function person(job: Job) {
    const user = await createUser()
    users.push(user)
    return createApplication(job, user)
  }

  test('two who write the same name make one label', async ({ assert }) => {
    const { company: mine, owner, job } = await company()
    const people = [await person(job), await person(job)]
    await Promise.all(
      ['Java', 'java', 'JAVA ', 'java'].map((name, index) =>
        putLabel(team(mine), owner, name.trim(), { applications: [people[index % 2].id] })
      )
    )
    const labels = await CompanyLabel.query().where('company_id', mine.id)
    assert.lengthOf(labels, 1)
    assert.lengthOf(await labelled().where('label_id', labels[0].id), 2)
  })

  test('merging, putting on and deleting accounts do not wait for each other', async ({
    assert,
  }) => {
    const { company: mine, owner, job } = await company()
    const people = await Promise.all(Array.from({ length: 6 }, () => person(job)))
    const from = await label(mine, owner, 'JVM', ...people)
    const into = await label(mine, owner, 'Java', ...people.slice(0, 3))
    const leaving = await User.findOrFail(people[1].candidateId!)
    await Promise.all([
      mergeLabels(mine, from.id, into.id),
      deleteAccount(leaving),
      label(mine, owner, 'Java', people[5]),
    ])
    const rows = await labelled().where('label_id', into.id)
    assert.sameMembers(
      rows.map((row) => row.application_id),
      people.filter((_, index) => index !== 1).map(({ id }) => id)
    )
  })

  test('nobody has a label after withdrawing, whoever was first', async ({ assert }) => {
    const { company: mine, owner, job } = await company()
    const application = await person(job)
    const trx = await db.transaction()
    await trx.from('applications').where('id', application.id).forUpdate().select('id')
    const put = putLabel(team(mine), owner, 'Java', { applications: [application.id] }).then(
      () => 'put',
      (error) => error.message
    )
    await new Promise((resolve) => setTimeout(resolve, 200))
    await trx.from('applications').where('id', application.id).update({ status: 'withdrawn' })
    await trx.commit()
    assert.equal(await put, 'This person cannot have a label any more.')
    assert.lengthOf(await CompanyLabel.query().where('company_id', mine.id), 0)
  })
})
