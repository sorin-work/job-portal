import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import { DateTime } from 'luxon'
import Application from '#models/application'
import ApplicationRating from '#models/application_rating'
import CandidatePreference from '#models/candidate_preference'
import type User from '#models/user'
import { serializeOpenAvailability } from '#presenters/availability_presenter'
import type { SharedPreferences } from '#domain/availability'
import { createApplication, createCompany, createJob, createUser } from '#tests/helpers'

const cvFile = app.makePath('tests/fixtures', 'cv.pdf')

// A number that turns up nowhere else in a page.
const SECRET = 73_519

const preferences = {
  openToWork: true,
  availableFrom: '2027-03-01',
  hoursPerWeek: 30,
  minPay: SECRET,
  minPayCurrency: 'EUR',
  minPayPeriod: 'year',
  shareMinPay: false,
  employmentTypes: ['contract', 'part_time'],
  remotePolicies: ['remote'],
  timeZone: 'Europe/Lisbon',
  workPermits: [
    { country: 'PT', needed: false },
    { country: 'US', needed: true },
  ],
}

const answered = (answers: Partial<SharedPreferences>): SharedPreferences => ({
  availableFrom: null,
  hoursPerWeek: null,
  minPay: null,
  employmentTypes: [],
  remotePolicies: [],
  timeZone: null,
  workPermits: [],
  ...answers,
})

test.group('Work preferences on the profile', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a candidate saves them, sees them again and clears them', async ({ client, assert }) => {
    const candidate = await createUser()
    const save = (body: object) =>
      client.put('/profile/preferences').json(body).withCsrfToken().loginAs(candidate).redirects(0)
    await save(preferences)

    const page = await client.get('/profile').withInertia().loginAs(candidate)
    page.assertInertiaPropsContains({
      preferences: {
        openToWork: true,
        answers: {
          availableFrom: '2027-03-01',
          hoursPerWeek: 30,
          minPay: { amount: SECRET, currency: 'EUR', period: 'year' },
          shareMinPay: false,
          employmentTypes: ['contract', 'part_time'],
          timeZone: 'Europe/Lisbon',
          workPermits: preferences.workPermits,
        },
      },
    })

    await save({})
    const row = await CandidatePreference.findOrFail(candidate.id)
    assert.isFalse(row.openToWork)
    assert.isNull(row.minPay)
    assert.isNull(row.minPayCurrency)
    assert.deepEqual(row.workPermits, [])
  })

  test('refuses what is not on the lists', async ({ client, assert }) => {
    const candidate = await createUser()
    for (const bad of [
      { availableFrom: '2027-02-31' },
      { hoursPerWeek: 200 },
      { minPay: 50 },
      { minPay: 50, minPayCurrency: 'XXX', minPayPeriod: 'year' },
      { employmentTypes: ['now and then'] },
      { timeZone: 'Mars/Olympus' },
      { workPermits: [{ country: 'ZZ', needed: true }] },
      { workPermits: [{ country: 'US' }] },
    ]) {
      const response = await client
        .put('/profile/preferences')
        .json(bad)
        .withCsrfToken()
        .loginAs(candidate)
        .redirects(0)
      assert.isNotEmpty(response.flashMessages().inputErrorsBag, JSON.stringify(bad))
    }
    assert.isNull(await CandidatePreference.find(candidate.id))
  })

  test('is for candidates only', async ({ client }) => {
    const { owner } = await createCompany()
    const response = await client.put('/profile/preferences').withCsrfToken().loginAs(owner)
    response.assertStatus(403)
  })

  test('for others only when open to work, and never with a private rate', async ({ assert }) => {
    const candidate = await createUser()
    const row = await CandidatePreference.create({
      userId: candidate.id,
      openToWork: true,
      hoursPerWeek: 30,
      minPay: SECRET,
      minPayCurrency: 'EUR',
      minPayPeriod: 'year',
    })
    await row.refresh()
    assert.equal(serializeOpenAvailability(row)!.hoursPerWeek, 30)
    assert.notInclude(JSON.stringify(serializeOpenAvailability(row)), String(SECRET))
    assert.notInclude(JSON.stringify(row.serialize()), String(SECRET))

    row.shareMinPay = true
    assert.equal(serializeOpenAvailability(row)!.minPay!.amount, SECRET)
    row.openToWork = false
    assert.isNull(serializeOpenAvailability(row))
    assert.isNull(serializeOpenAvailability(null))
  })
})

test.group('Work preferences on an application', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  async function saveProfile(candidate: User) {
    await CandidatePreference.create({
      userId: candidate.id,
      openToWork: true,
      hoursPerWeek: 30,
      minPay: SECRET,
      minPayCurrency: 'EUR',
      minPayPeriod: 'year',
      timeZone: 'Europe/Lisbon',
    })
  }

  test('the form is filled in from the profile and keeps its own copy', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()
    await saveProfile(candidate)

    const form = await client.get(`${job.path}/apply`).withInertia().loginAs(candidate)
    form.assertInertiaPropsContains({ preferences: { hoursPerWeek: 30, shareMinPay: false } })

    await client
      .post(`${job.path}/apply`)
      .file('cv', cvFile)
      .field('preferences[availableFrom]', '2027-04-01')
      .field('preferences[hoursPerWeek]', '20')
      .field('preferences[shareMinPay]', '0')
      .field('preferences[employmentTypes][0]', 'contract')
      .field('preferences[workPermits][0][country]', 'US')
      .field('preferences[workPermits][0][needed]', '1')
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)

    const profile = await CandidatePreference.findOrFail(candidate.id)
    assert.equal(profile.hoursPerWeek, 30)
    profile.hoursPerWeek = 40
    await profile.save()

    const application = await Application.findByOrFail('job_id', job.id)
    assert.deepEqual(
      application.preferences,
      answered({
        availableFrom: '2027-04-01',
        hoursPerWeek: 20,
        employmentTypes: ['contract'],
        workPermits: [{ country: 'US', needed: true }],
      })
    )
    const own = await client.get(`/applications/${application.id}`).withInertia().loginAs(candidate)
    own.assertInertiaPropsContains({ application: { preferences: { hoursPerWeek: 20 } } })
  })

  test('what was not in the form is not taken from the profile', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()
    await saveProfile(candidate)
    await client
      .post(`${job.path}/apply`)
      .file('cv', cvFile)
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    const application = await Application.findByOrFail('job_id', job.id)
    assert.isNull(application.preferences)
  })

  test('a private minimum pay reaches no employer page, export or stored copy', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()
    await saveProfile(candidate)
    // Sent although it is private, as a careless client would.
    await client
      .post(`${job.path}/apply`)
      .file('cv', cvFile)
      .field('preferences[hoursPerWeek]', '20')
      .field('preferences[minPay]', String(SECRET))
      .field('preferences[minPayCurrency]', 'EUR')
      .field('preferences[minPayPeriod]', 'year')
      .field('preferences[shareMinPay]', '0')
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)

    const stored = await db.from('applications').where('job_id', job.id).firstOrFail()
    assert.notInclude(JSON.stringify(stored), String(SECRET))

    const list = `/employer/jobs/${job.id}/applicants`
    const show = await client
      .get(`/employer/applications/${stored.id}`)
      .withInertia()
      .loginAs(owner)
    const props = show.inertiaProps as { application: { preferences: SharedPreferences } }
    // The same as when no pay was entered: no hint that there is one.
    assert.deepEqual(props.application.preferences, answered({ hoursPerWeek: 20 }))

    for (const url of [
      `/employer/applications/${stored.id}`,
      list,
      `${list}.csv`,
      `${list}?start_by=2027-03-01&min_hours=10`,
    ]) {
      const response = await client.get(url).loginAs(owner)
      response.assertStatus(200)
      assert.notInclude(response.text(), String(SECRET), url)
      assert.notInclude(response.text(), 'shareMinPay', url)
    }
    // Filtering by pay does nothing, on either side of the number.
    for (const query of ['min_pay=1', 'max_pay=1', 'minPay=99999999', 'sort=min_pay']) {
      const response = await client.get(`${list}?${query}`).withInertia().loginAs(owner)
      assert.lengthOf((response.inertiaProps as { applications: unknown[] }).applications, 1)
    }
  })

  test('a shared minimum pay is on the application but not in the export', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    await client
      .post(`${job.path}/apply`)
      .file('cv', cvFile)
      .field('preferences[minPay]', String(SECRET))
      .field('preferences[minPayCurrency]', 'EUR')
      .field('preferences[minPayPeriod]', 'year')
      .field('preferences[shareMinPay]', '1')
      .withCsrfToken()
      .loginAs(await createUser())
      .redirects(0)
    const { id } = await Application.findByOrFail('job_id', job.id)
    const show = await client.get(`/employer/applications/${id}`).withInertia().loginAs(owner)
    show.assertInertiaPropsContains({
      application: {
        preferences: { minPay: { amount: SECRET, currency: 'EUR', period: 'year' } },
      },
    })
    const csv = await client.get(`/employer/jobs/${job.id}/applicants.csv`).loginAs(owner)
    assert.notInclude(csv.text(), String(SECRET))
  })

  test('a mistake sends the form back and nothing is stored', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    await client
      .post(`${job.path}/apply`)
      .file('cv', cvFile)
      .field('preferences[hoursPerWeek]', '500')
      .withCsrfToken()
      .loginAs(await createUser())
      .redirects(0)
    assert.lengthOf(await Application.query().where('job_id', job.id), 0)
  })

  test('deleting the account removes the preferences everywhere', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser({ password: 'candidate-password' })
    await saveProfile(candidate)
    const application = await createApplication(job, candidate)
    application.preferences = answered({ hoursPerWeek: 20 })
    await application.save()

    await client
      .post('/account/delete')
      .form({ password: 'candidate-password' })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    await application.refresh()
    assert.isNotNull(application.anonymisedAt)
    assert.isNull(application.preferences)
    assert.isNull(await CandidatePreference.find(candidate.id))
  })
})

test.group('Filtering applicants by availability', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  type Props = {
    applications: Array<{ name: string }>
    availability: { startBy: string | null; minHours: number | null; leftOut: number }
    meta: { lastPage: number }
  }

  async function setup() {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const add = async (
      name: string,
      answers: Partial<SharedPreferences> | null,
      status: Application['status'] = 'new'
    ) => {
      const application = await createApplication(job, await createUser({ fullName: name }), status)
      application.preferences = answers ? answered(answers) : null
      application.createdAt = DateTime.now().minus({ days: 1 })
      return application.save()
    }
    return { job, owner, add }
  }

  test('by start and hours; people who did not answer come last, not off', async ({
    client,
    assert,
  }) => {
    const { job, owner, add } = await setup()
    await add('Fits', { availableFrom: '2027-03-01', hoursPerWeek: 40 })
    await add('Too late', { availableFrom: '2027-03-02', hoursPerWeek: 40 })
    await add('Too few', { availableFrom: '2027-01-01', hoursPerWeek: 20 })
    await add('No hours', { availableFrom: '2027-01-01' })
    await add('Silent', null)
    const get = async (query: string) => {
      const response = await client
        .get(`/employer/jobs/${job.id}/applicants?${query}`)
        .withInertia()
        .loginAs(owner)
      const props = response.inertiaProps as Props
      return { names: props.applications.map((a) => a.name), leftOut: props.availability.leftOut }
    }

    assert.deepEqual(await get('start_by=2027-03-01&min_hours=30'), {
      names: ['Fits', 'Silent', 'No hours'],
      leftOut: 2,
    })
    assert.deepEqual(await get('start_by=2027-03-01'), {
      names: ['No hours', 'Too few', 'Fits', 'Silent'],
      leftOut: 1,
    })
    const all = { names: ['Silent', 'No hours', 'Too few', 'Too late', 'Fits'], leftOut: 0 }
    assert.deepEqual(await get(''), all)
    assert.deepEqual(await get('start_by=0000-00-00&min_hours=x'), all)
  })

  test('together with stage, name, rating and pages', async ({ client, assert }) => {
    const { job, owner, add } = await setup()
    await add('Ana Low', { hoursPerWeek: 40 }, 'interview')
    const high = await add('Ana High', { hoursPerWeek: 40 }, 'interview')
    const silent = await add('Ana Silent', null, 'interview')
    await add('Ana New', { hoursPerWeek: 40 })
    await add('Tom', { hoursPerWeek: 40 }, 'interview')
    await add('Ana Few', { hoursPerWeek: 10 }, 'interview')
    await ApplicationRating.create({ applicationId: high.id, userId: owner.id, score: 3 })
    await ApplicationRating.create({ applicationId: silent.id, userId: owner.id, score: 5 })
    const url = `/employer/jobs/${job.id}/applicants?min_hours=30`

    const mixed = await client
      .get(`${url}&stage=interview&q=ana&sort=rating`)
      .withInertia()
      .loginAs(owner)
    const props = mixed.inertiaProps as Props
    assert.deepEqual(
      props.applications.map((a) => a.name),
      ['Ana High', 'Ana Low', 'Ana Silent']
    )
    assert.equal(props.availability.leftOut, 1)

    for (let i = 0; i < 50; i++) await add(`Extra ${i}`, { hoursPerWeek: 35 })
    const second = await client.get(`${url}&page=2`).withInertia().loginAs(owner)
    const last = second.inertiaProps as Props
    assert.equal(last.meta.lastPage, 2)
    assert.equal(last.applications.at(-1)!.name, 'Ana Silent')
  })
})
