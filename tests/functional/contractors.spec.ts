import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { ApiClient, ApiResponse } from '@japa/api-client'
import Application from '#models/application'
import AuditLog from '#models/audit_log'
import CandidatePreference from '#models/candidate_preference'
import Company from '#models/company'
import Engagement from '#models/engagement'
import Offer from '#models/offer'
import Timesheet from '#models/timesheet'
import TimesheetDay from '#models/timesheet_day'
import User from '#models/user'
import EngagementUpdateNotification from '#mails/engagement_update_notification'
import TimesheetDecisionNotification from '#mails/timesheet_decision_notification'
import TimesheetReminderNotification from '#mails/timesheet_reminder_notification'
import TimesheetsWaitingNotification from '#mails/timesheets_waiting_notification'
import { addDays, localTime, mondayOf } from '#domain/weeks'
import { deleteAccount } from '#services/account_deletion'
import {
  WorkRefused,
  findForCompany,
  remindOfWeeks,
  setRate,
  startEngagement,
  updateEngagement,
} from '#services/engagement_service'
import {
  announceWaitingWeeks,
  approveSheet,
  askForCorrection,
  findSheetForCompany,
  saveCorrection,
  saveWeek,
  sendBack,
  takeBack,
} from '#services/timesheet_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  wholeTeam,
} from '#tests/helpers'

const TODAY = localTime('UTC').day
const THIS_WEEK = mondayOf(TODAY)
const LAST_WEEK = addDays(THIS_WEEK, -7)

/** A week of the last year that has both of these in it, by the first digits of a day. */
function weekAcross(changes: (before: string, after: string) => boolean) {
  for (let monday = LAST_WEEK; ; monday = addDays(monday, -7)) {
    if (changes(monday, addDays(monday, 6))) return monday
  }
}

/** Somebody who was hired and works for 33.30 an hour, up to 40 hours a week. */
async function engaged(
  terms: Partial<Parameters<typeof startEngagement>[2]> = {},
  setup: { company?: Company; owner?: User; contractor?: User } = {}
) {
  const made = setup.company ? null : await createCompany()
  const company = setup.company ?? made!.company
  const owner = setup.owner ?? made!.owner
  const application = await createApplication(await createJob(company), setup.contractor, 'hired')
  const contractor = await User.findOrFail(application.candidateId!)
  const engagement = await startEngagement(application, owner, {
    title: 'Writer',
    currency: 'EUR',
    rate: 3330,
    weeklyLimitMinutes: 2400,
    startsOn: addDays(LAST_WEEK, -350),
    endsOn: null,
    ...terms,
  })
  return { company, owner, application, contractor, engagement }
}
type Set = Awaited<ReturnType<typeof engaged>>

/** Times from Monday on. */
const typed = (monday: string, ...times: string[]) =>
  times.map((time, index) => ({ day: addDays(monday, index), time, note: '' }))

const submitted = ({ engagement, contractor }: Set, monday: string, ...times: string[]) =>
  saveWeek(engagement.id, contractor, monday, typed(monday, ...times), true)

async function approve({ company, owner }: Set, sheet: Timesheet, by = owner) {
  const found = await findSheetForCompany(wholeTeam(company), sheet.id)
  return approveSheet(found, by, { version: sheet.version, acceptOverLimit: true })
}

const fresh = (sheet: Timesheet) => Timesheet.findOrFail(sheet.id)

/** The sheet as it is stored now. */
async function stored(sheet: Timesheet) {
  const row = await fresh(sheet)
  return row.serialize()
}

async function statusOf(sheet: Timesheet) {
  const { status } = await fresh(sheet)
  return status
}

async function load({ company, engagement }: Set) {
  return findForCompany(wholeTeam(company), engagement.id)
}

/** The messages next to the fields of a form, by field. */
function problems(response: ApiResponse): Record<string, unknown> {
  return response.flashMessage('inputErrorsBag') ?? response.flashMessage('errorsBag') ?? {}
}

/** Requests of one person; answers the errors and messages for the next page. */
function as(client: ApiClient, user: User) {
  const send = async (method: 'get' | 'post' | 'put' | 'delete', url: string, body = {}) =>
    client[method](url).json(body).withCsrfToken().loginAs(user).redirects(0)
  return {
    post: (url: string, body?: object) => send('post', url, body),
    put: (url: string, body?: object) => send('put', url, body),
    delete: (url: string) => send('delete', url),
    page: async (url: string) => {
      const response = await client.get(url).withInertia().loginAs(user)
      response.assertStatus(200)
      return response.inertiaProps as any
    },
    status: async (url: string) => {
      const response = await client.get(url).loginAs(user).redirects(0)
      return response.status()
    },
  }
}

async function refusal(work: Promise<unknown>): Promise<string> {
  try {
    await work
  } catch (error) {
    if (error instanceof WorkRefused) return error.message
    throw error
  }
  throw new Error('It was not refused')
}

test.group('Engagements: starting', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  const form = {
    title: 'Writer',
    currency: 'EUR',
    rate: '42,50',
    weeklyHours: '37.5',
    startsOn: TODAY,
    endsOn: '',
  }

  test('from a hired application, without an offer', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { company } = await createCompany()
    const member = await addMember(company)
    const application = await createApplication(await createJob(company), undefined, 'hired')
    const page = await as(client, member).page(`/employer/work/new?application=${application.id}`)
    assert.isNull(page.from)
    assert.equal(page.initial.title, 'Backend Developer')
    assert.equal(page.initial.rate, '')

    await as(client, member).post('/employer/work', { ...form, applicationId: application.id })
    const engagement = await Engagement.query()
      .where('application_id', application.id)
      .preload('rates')
      .firstOrFail()
    assert.deepInclude(engagement.serialize(), {
      companyId: company.id,
      contractorId: application.candidateId,
      offerId: null,
      weeklyLimitMinutes: 2250,
      startsOn: TODAY,
      endsOn: null,
    })
    assert.deepEqual(engagement.ratesFrom, [{ from: TODAY, rate: 4250 }])
    mails.assertQueuedCount(EngagementUpdateNotification, 1)
    const log = await AuditLog.findByOrFail('action', 'work.engagement_start')
    assert.equal(log.companyId, company.id)

    // Both applications pages lead there.
    const team = await as(client, member).page(`/employer/applications/${application.id}`)
    assert.equal(team.work.engagement.id, engagement.id)
    const contractor = await User.findOrFail(application.candidateId!)
    const own = await as(client, contractor).page(`/applications/${application.id}`)
    assert.equal(own.work.engagement.id, engagement.id)
  })

  test('the accepted offer fills the form, and the rate cannot be lower', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const application = await createApplication(await createJob(company), undefined, 'hired')
    const starts = addDays(TODAY, 3)
    const offer = await Offer.create({
      applicationId: application.id,
      version: 1,
      status: 'accepted',
      role: 'Technical Writer',
      kind: 'contractor',
      payCents: 5025,
      payCurrency: 'GBP',
      payPeriod: 'hour',
      hoursPerWeek: 22.5,
      startDate: DateTime.fromISO(starts),
      endDate: null,
      validUntil: DateTime.now(),
      body: 'x',
      record: '{}',
      recordHash: 'x',
      signing: 'typed',
      sentAt: DateTime.now(),
      expiresAt: DateTime.now().plus({ days: 1 }),
      acceptedAt: DateTime.now(),
    })
    const page = await as(client, owner).page(`/employer/work/new?application=${application.id}`)
    assert.equal(page.from, 'offer')
    assert.deepEqual(page.initial, {
      title: 'Technical Writer',
      currency: 'GBP',
      rate: '50.25',
      weeklyHours: '22:30',
      startsOn: starts,
      endsOn: '',
    })
    const terms = {
      title: 'Technical Writer',
      currency: 'GBP',
      weeklyLimitMinutes: 1350,
      startsOn: starts,
      endsOn: null,
    }
    const start = (values: object) =>
      startEngagement(application, owner, { ...terms, rate: 5025, ...values })
    assert.include(await refusal(start({ rate: 5024 })), '£50.25')
    assert.include(await refusal(start({ currency: 'EUR' })), '£50.25')
    const engagement = await start({})
    assert.equal(engagement.offerId, offer.id)
  })

  test('nobody who was not hired, and nobody of another company', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const { owner: stranger } = await createCompany()
    const job = await createJob(company)
    const offered = await createApplication(job, undefined, 'offer')
    const hired = await createApplication(job, undefined, 'hired')
    const response = await as(client, owner).post('/employer/work', {
      ...form,
      applicationId: offered.id,
    })
    assert.equal(response.flashMessage('error'), 'Only somebody who was hired can start to work.')
    const other = await as(client, stranger).post('/employer/work', {
      ...form,
      applicationId: hired.id,
    })
    other.assertStatus(404)
    assert.lengthOf(await Engagement.all(), 0)
  })

  test('nonsense in the form is refused by field', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const application = await createApplication(await createJob(company), undefined, 'hired')
    const send = (values: object) =>
      as(client, owner).post('/employer/work', {
        ...form,
        applicationId: application.id,
        ...values,
      })
    const wrong = await send({
      title: '',
      rate: '1.000',
      weeklyHours: '81',
      startsOn: '2027-02-30',
      endsOn: 'soon',
    })
    assert.properties(problems(wrong), ['title', 'rate', 'weeklyHours', 'startsOn', 'endsOn'])
    const backwards = await send({ endsOn: addDays(TODAY, -1) })
    assert.property(problems(backwards), 'endsOn')
    const old = await send({ startsOn: addDays(TODAY, -400) })
    assert.property(problems(old), 'startsOn')
    assert.lengthOf(await Engagement.all(), 0)
  })

  test('a second one for the same days is refused, one afterwards is not', async ({ assert }) => {
    const set = await engaged({ startsOn: LAST_WEEK, endsOn: TODAY })
    const terms = { title: 'More', currency: 'EUR', rate: 100, weeklyLimitMinutes: 60 }
    const again = (startsOn: string) =>
      startEngagement(set.application, set.owner, { ...terms, startsOn, endsOn: null })
    assert.include(await refusal(again(TODAY)), 'already')
    await again(addDays(TODAY, 1))
    // The first one cannot grow into the second either.
    const longer = { title: 'Writer', weeklyLimitMinutes: 2400, endsOn: addDays(TODAY, 1) }
    assert.include(
      await refusal(updateEngagement(set.engagement.id, set.owner, longer)),
      'another engagement'
    )
  })

  test('a suspended company starts nothing new, and settles what there is', async ({ assert }) => {
    const set = await engaged()
    const other = await createApplication(await createJob(set.company), undefined, 'hired')
    await set.company.merge({ suspendedAt: DateTime.now(), suspendedReason: 'Spam' }).save()
    const terms = { title: 'X', currency: 'EUR', rate: 100, weeklyLimitMinutes: 60 }
    const start = startEngagement(other, set.owner, { ...terms, startsOn: TODAY, endsOn: null })
    assert.include(await refusal(start), 'suspended')
    // Work that was done is paid.
    const sheet = await submitted(set, LAST_WEEK, '8')
    await approve(set, sheet)
    assert.equal(await statusOf(sheet), 'approved')
    const id = set.engagement.id
    const values = { title: 'Writer', weeklyLimitMinutes: 2400 }
    await updateEngagement(id, set.owner, { ...values, endsOn: TODAY })
    assert.include(
      await refusal(updateEngagement(id, set.owner, { ...values, endsOn: null })),
      'suspended'
    )
  })
})

test.group('Timesheets: entering time', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('a week from the first line to the approval', async ({ client, assert }) => {
    const set = await engaged()
    const { contractor, owner, engagement } = set
    const me = as(client, contractor)
    const team = as(client, owner)
    const url = `/work/${engagement.id}/weeks/${LAST_WEEK}`
    const days = [
      { day: LAST_WEEK, time: '7:35', note: 'Handbook' },
      { day: addDays(LAST_WEEK, 1), time: '7,5', note: '' },
      { day: addDays(LAST_WEEK, 2), time: '', note: '' },
    ]
    const saving = await me.put(url, { days })
    saving.assertHeader('location', url)
    const sheet = await Timesheet.query().preload('days').firstOrFail()
    assert.deepInclude(sheet.serialize(), { status: 'draft', minutes: 905, amount: null })
    assert.lengthOf(sheet.days, 2)

    // The company knows nothing of a draft.
    const before = await team.page(`/employer/work/${engagement.id}`)
    assert.deepInclude(before.weeks[1], { monday: LAST_WEEK, status: null, minutes: null })
    const { waiting: none } = await team.page('/employer/work')
    assert.lengthOf(none, 0)
    assert.equal(await team.status(`/employer/work/weeks/${sheet.id}`), 302)

    await me.put(url, { days, submit: true })
    const { waiting } = await team.page('/employer/work')
    assert.lengthOf(waiting, 1)
    // 15:05 at 33.30 is 502.275, half a cent goes up.
    assert.deepInclude(waiting[0], { id: sheet.id, minutes: 905, amount: 50228, overLimit: 0 })
    const page = await team.page(`/employer/work/weeks/${sheet.id}`)
    assert.equal(page.sheet.days[0].note, 'Handbook')
    assert.notProperty(page.engagement, 'timeZone')

    const { mails } = mail.fake()
    const approval = await team.post(`/employer/work/weeks/${sheet.id}/approve`, {
      version: page.sheet.version,
    })
    approval.assertHeader('location', '/employer/work')
    mails.assertQueuedCount(TimesheetDecisionNotification, 1)
    await sheet.refresh()
    await sheet.load('days')
    assert.deepInclude(sheet.serialize(), {
      status: 'approved',
      amount: 50228,
      weeklyLimitMinutes: 2400,
      approvedById: owner.id,
    })
    assert.deepEqual(
      sheet.days.map(({ rate }) => rate),
      [3330, 3330]
    )

    // Locked for both.
    await me.put(url, { days: [{ day: LAST_WEEK, time: '10' }] })
    await me.post(`${url}/take-back`)
    await team.post(`/employer/work/weeks/${sheet.id}/return`, {
      version: sheet.version,
      reason: 'Changed my mind',
    })
    assert.deepInclude(await stored(sheet), { status: 'approved', minutes: 905 })
    const actions = await AuditLog.query().where('subject_type', 'timesheet')
    assert.deepEqual(
      actions.map(({ action }) => action),
      ['work.week_approve']
    )
  })

  test('a week across the end of a month, and of a year', async ({ assert }) => {
    const set = await engaged()
    // The latest turn of a year with a week across it can be two years ago.
    await db.from('engagements').update({ starts_on: addDays(TODAY, -800) })
    const month = weekAcross((a, b) => a.slice(5, 7) !== b.slice(5, 7))
    const year = weekAcross((a, b) => a.slice(0, 4) !== b.slice(0, 4))
    for (const monday of new Set([month, year])) {
      const sheet = await submitted(set, monday, '1', '1', '1', '1', '1', '1', '1')
      const approved = await approve(set, sheet)
      assert.deepInclude(approved.serialize(), { weekStartsOn: monday, minutes: 420 })
      const kept = await TimesheetDay.query().where('timesheet_id', sheet.id).orderBy('day')
      assert.deepEqual(
        [kept[0].day, kept[6].day],
        [monday, addDays(monday, 6)],
        'the days come back as they were entered'
      )
    }
  })

  test('only days of the engagement, and none that has not come', async ({ client, assert }) => {
    const set = await engaged({ startsOn: addDays(LAST_WEEK, 2) })
    const me = as(client, set.contractor)
    const base = `/work/${set.engagement.id}/weeks`
    const page = await me.page(`${base}/${LAST_WEEK}`)
    assert.lengthOf(page.week.days, 5)
    assert.isNull(page.week.previous)

    const early = await me.put(`${base}/${LAST_WEEK}`, { days: typed(LAST_WEEK, '8', '', '8') })
    assert.deepEqual(Object.keys(problems(early)), ['days.0.time'])
    const tomorrow = await me.put(`${base}/${mondayOf(TODAY)}`, {
      days: [{ day: addDays(TODAY, 1), time: '8' }],
    })
    assert.deepEqual(Object.keys(problems(tomorrow)), ['days.0.time'])
    assert.lengthOf(await Timesheet.all(), 0)
    // Not a Monday, before the start, still to come, and no date.
    for (const monday of [
      addDays(LAST_WEEK, 1),
      addDays(LAST_WEEK, -7),
      addDays(THIS_WEEK, 7),
      '2027-13-45',
    ]) {
      assert.equal(await me.status(`${base}/${monday}`), 404, monday)
    }
  })

  test('the day is that of the contractor', async ({ assert }) => {
    // Somewhere it is another day than in Greenwich at any moment.
    const [zone, day] = ['Pacific/Kiritimati', 'Pacific/Pago_Pago']
      .map((name) => [name, localTime(name).day])
      .find(([, local]) => local !== TODAY)!
    const contractor = await createUser()
    await CandidatePreference.create({
      userId: contractor.id,
      openToWork: false,
      shareMinPay: false,
      employmentTypes: [],
      remotePolicies: [],
      workPermits: [],
      timeZone: zone,
    })
    const set = await engaged({}, { contractor })
    assert.equal(set.engagement.timeZone, zone)
    const save = (on: string) =>
      saveWeek(
        set.engagement.id,
        contractor,
        mondayOf(on),
        [{ day: on, time: '1', note: '' }],
        false
      )
    await save(day)
    try {
      await save(addDays(day, 1))
      assert.fail('That day has not come there')
    } catch (error) {
      assert.match((error as Error).message, /check the times|not begun/)
    }
  })

  test('nothing to submit, too early, and taking it back', async ({ assert }) => {
    const set = await engaged()
    const { engagement, contractor } = set
    assert.include(await refusal(submitted(set, LAST_WEEK, '')), 'no time')
    if (TODAY < addDays(THIS_WEEK, 4)) {
      assert.include(await refusal(submitted(set, THIS_WEEK, '0:30')), 'from')
      assert.lengthOf(await Timesheet.all(), 0)
    }
    const sheet = await submitted(set, LAST_WEEK, '8')
    assert.include(
      await refusal(saveWeek(engagement.id, contractor, LAST_WEEK, [], false)),
      'Take it back'
    )
    await takeBack(engagement.id, contractor, LAST_WEEK)
    assert.equal(await statusOf(sheet), 'draft')
    assert.include(
      await refusal(takeBack(engagement.id, contractor, LAST_WEEK)),
      'not wait for approval'
    )
  })

  test('an engagement of somebody else is not there', async ({ client, assert }) => {
    const set = await engaged()
    const sheet = await submitted(set, LAST_WEEK, '8')
    const stranger = as(client, await createUser())
    const { owner: rival } = await createCompany()
    const week = `/work/${set.engagement.id}/weeks/${LAST_WEEK}`
    const { engagements } = await stranger.page('/work')
    assert.lengthOf(engagements, 0)
    for (const url of [`/work/${set.engagement.id}`, week]) {
      assert.equal(await stranger.status(url), 404)
      // The company has its own pages.
      assert.equal(await as(client, set.owner).status(url), 404)
    }
    const writing = await stranger.put(week, { days: typed(LAST_WEEK, '9') })
    writing.assertStatus(404)
    const other = as(client, rival)
    for (const url of [`/employer/work/${set.engagement.id}`, `/employer/work/weeks/${sheet.id}`]) {
      assert.equal(await other.status(url), 404)
      assert.equal(await as(client, set.contractor).status(url), 403)
    }
    const deciding = await other.post(`/employer/work/weeks/${sheet.id}/approve`, {
      version: sheet.version,
    })
    deciding.assertStatus(404)
    const changing = await other.put(`/employer/work/${set.engagement.id}`, {
      title: 'Mine',
      weeklyHours: '1',
    })
    changing.assertStatus(404)
    assert.equal(await statusOf(sheet), 'submitted')
    const visitor = await client.get('/work').redirects(0)
    visitor.assertHeader('location', '/login?next=%2Fwork')
  })
})

test.group('Timesheets: deciding', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('time above the limit can be submitted, and needs a word of its own', async ({
    client,
    assert,
  }) => {
    const set = await engaged({ weeklyLimitMinutes: 600 })
    const sheet = await submitted(set, LAST_WEEK, '8', '2:01')
    const team = as(client, set.owner)
    const { waiting } = await team.page('/employer/work')
    assert.equal(waiting[0].overLimit, 1)
    const url = `/employer/work/weeks/${sheet.id}/approve`
    const refused = await team.post(url, { version: sheet.version })
    assert.property(problems(refused), 'acceptOverLimit')
    assert.equal(await statusOf(sheet), 'submitted')
    await team.post(url, { version: sheet.version, acceptOverLimit: true })
    assert.deepInclude(await stored(sheet), {
      status: 'approved',
      minutes: 601,
      weeklyLimitMinutes: 600,
    })
    // Another limit later does not reach back.
    const values = { title: 'Writer', endsOn: null }
    await updateEngagement(set.engagement.id, set.owner, { ...values, weeklyLimitMinutes: 60 })
    const { weeks } = await team.page(`/employer/work/${set.engagement.id}`)
    assert.equal(weeks[1].overLimit, 1)
  })

  test('sent back with a reason, changed and approved', async ({ client, assert }) => {
    const set = await engaged()
    const sheet = await submitted(set, LAST_WEEK, '8')
    const team = as(client, set.owner)
    const url = `/employer/work/weeks/${sheet.id}`
    const silent = await team.post(`${url}/return`, { version: sheet.version, reason: ' ' })
    assert.property(problems(silent), 'reason')

    const { mails } = mail.fake()
    await team.post(`${url}/return`, { version: sheet.version, reason: 'Friday is missing.' })
    mails.assertQueuedCount(TimesheetDecisionNotification, 1)
    const me = as(client, set.contractor)
    const week = `/work/${set.engagement.id}/weeks/${LAST_WEEK}`
    const page = await me.page(week)
    assert.equal(page.week.sheet.returnReason, 'Friday is missing.')
    assert.isTrue(page.week.canEdit)

    // What the contractor changes now is not for the company to see yet.
    await me.put(week, { days: typed(LAST_WEEK, '8', '', '', '', '4') })
    const hidden = await team.page(url)
    assert.isEmpty(hidden.sheet.days)
    assert.isNull(hidden.sheet.minutes)
    const { weeks } = await team.page(`/employer/work/${set.engagement.id}`)
    assert.deepInclude(weeks[1], { status: 'returned', minutes: null, amount: null })

    const again = await submitted(set, LAST_WEEK, '8', '', '', '', '4')
    const approved = await approve(set, again)
    assert.equal(approved.minutes, 720)
    assert.isNull(approved.returnReason)
  })

  test('an approval counts for what was on the page', async ({ client, assert }) => {
    const set = await engaged()
    const seen = await submitted(set, LAST_WEEK, '8')
    const team = as(client, set.owner)
    const url = `/employer/work/weeks/${seen.id}/approve`
    const attempt = async (version: number) => {
      const response = await team.post(url, { version })
      return String(response.flashMessage('error') ?? '')
    }
    await takeBack(set.engagement.id, set.contractor, LAST_WEEK)
    assert.include(await attempt(seen.version), 'has changed')
    const again = await submitted(set, LAST_WEEK, '12')
    assert.include(await attempt(seen.version), 'has changed')
    // Another rate changes what the approval costs.
    await setRate(set.engagement.id, set.owner, { startsOn: LAST_WEEK, rate: 9900 })
    assert.include(await attempt(again.version), 'has changed')
    assert.equal(await statusOf(seen), 'submitted')

    const page = await team.page(`/employer/work/weeks/${seen.id}`)
    assert.equal(page.sheet.amount, 12 * 9900)
    assert.equal(await attempt(page.sheet.version), '')
    assert.deepInclude(await stored(seen), { status: 'approved', amount: 12 * 9900 })
    // A second click, or a colleague with the same page.
    assert.include(await attempt(page.sheet.version), 'approved already')
  })

  test('nobody decides about their own hours or terms', async ({ client, assert }) => {
    // Hired as a candidate, and an admin since: admins work for the house company.
    const contractor = await createUser()
    const { company, owner } = await createCompany()
    await company.merge({ isHouse: true }).save()
    const set = await engaged({}, { company, owner, contractor })
    contractor.role = 'admin'
    await contractor.save()

    const me = as(client, contractor)
    const week = `/work/${set.engagement.id}/weeks/${LAST_WEEK}`
    await me.put(week, { days: typed(LAST_WEEK, '8'), submit: true })
    const sheet = await Timesheet.firstOrFail()
    assert.equal(sheet.status, 'submitted')
    const { waiting, worksHereToo } = await me.page('/employer/work')
    assert.isTrue(waiting[0].isOwn)
    assert.isTrue(worksHereToo)

    const { version } = sheet
    const id = set.engagement.id
    const own = await me.post(`/employer/work/weeks/${sheet.id}/approve`, { version })
    assert.include(String(own.flashMessage('error')), 'Somebody else')
    await me.post(`/employer/work/${id}/rates`, { rate: '500', startsOn: TODAY })
    await me.put(`/employer/work/${id}`, { title: 'Boss', weeklyHours: '80', endsOn: '' })
    await me.delete(`/employer/work/${id}`)
    const after = await findForCompany(wholeTeam(company), id)
    assert.lengthOf(after.rates, 1)
    assert.equal(after.title, 'Writer')
    assert.equal(await statusOf(sheet), 'submitted')
    // Another admin may.
    const admin = await createUser({ role: 'admin' })
    await as(client, admin).post(`/employer/work/weeks/${sheet.id}/approve`, { version })
    assert.deepInclude(await stored(sheet), { status: 'approved', approvedById: admin.id })
  })

  test('who approved is a former member once the account is gone', async ({ client, assert }) => {
    const set = await engaged()
    const colleague = await addMember(set.company)
    const sheet = await approve(set, await submitted(set, LAST_WEEK, '8'), colleague)
    await deleteAccount(colleague)
    const page = await as(client, set.owner).page(`/employer/work/weeks/${sheet.id}`)
    assert.equal(page.approvedBy, 'Former member')
    assert.equal(page.sheet.status, 'approved')
    // And when the last one has left, the contractor is told.
    await deleteAccount(set.owner)
    const own = await as(client, set.contractor).page(`/work/${set.engagement.id}`)
    assert.isTrue(own.nobodyThere)
  })
})

test.group('Timesheets: rates and the end', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('another rate from the middle of a week, approved weeks keep theirs', async ({
    client,
    assert,
  }) => {
    const set = await engaged()
    const earlier = addDays(LAST_WEEK, -7)
    const old = await approve(set, await submitted(set, earlier, '10'))
    const open = await submitted(set, LAST_WEEK, '7:35', '0:20', '7:05')
    const team = as(client, set.owner)
    const url = `/employer/work/${set.engagement.id}/rates`
    const reachingBack = await team.post(url, { rate: '50', startsOn: addDays(earlier, 3) })
    assert.include(JSON.stringify(problems(reachingBack)), 'approved and keep their rate')
    const cheaper = await team.post(url, { rate: '30', startsOn: LAST_WEEK })
    assert.include(JSON.stringify(problems(cheaper)), 'only start in the future')

    await team.post(url, { rate: '49.99', startsOn: addDays(LAST_WEEK, 2) })
    const page = await team.page(`/employer/work/weeks/${open.id}`)
    // 7:55 at 33.30 = 263.625, 7:05 at 49.99 = 354.0958.
    assert.deepEqual(page.sheet.lines, [
      { minutes: 475, rate: 3330, amount: 26363 },
      { minutes: 425, rate: 4999, amount: 35410 },
    ])
    assert.equal(page.sheet.amount, 61773)
    const approved = await approve(set, await fresh(open))
    assert.equal(approved.amount, 61773)
    assert.deepInclude(await stored(old), { amount: 33300, version: old.version })

    // A lower one that is planned, and dropped when the end comes first.
    await team.post(url, { rate: '20', startsOn: addDays(TODAY, 10) })
    await updateEngagement(set.engagement.id, set.owner, {
      title: 'Writer',
      weeklyLimitMinutes: 2400,
      endsOn: addDays(TODAY, 5),
    })
    const { rates } = await load(set)
    assert.lengthOf(rates, 2)
  })

  test('ended early: open weeks can still be settled', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const set = await engaged()
    const team = as(client, set.owner)
    const url = `/employer/work/${set.engagement.id}`
    const end = (endsOn: string) => team.put(url, { title: 'Writer', weeklyHours: '40', endsOn })
    const past = await end(addDays(TODAY, -1))
    assert.property(problems(past), 'endsOn')
    await end(TODAY)
    const { endsOn: last } = await load(set)
    assert.equal(last, TODAY)
    // Started and changed; saving the same again is no news.
    await end(TODAY)
    mails.assertQueuedCount(EngagementUpdateNotification, 2)
    assert.lengthOf(await AuditLog.query().where('action', 'work.engagement_update'), 1)

    await db
      .from('engagements')
      .where('id', set.engagement.id)
      .update({ ends_on: addDays(LAST_WEEK, 1) })
    const sheet = await submitted(set, LAST_WEEK, '8', '8')
    await approve(set, sheet)
    assert.equal(await statusOf(sheet), 'approved')
    const { week } = await as(client, set.contractor).page(
      `/work/${set.engagement.id}/weeks/${LAST_WEEK}`
    )
    assert.lengthOf(week.days, 2)
    assert.isNull(week.next)
    const now = await team.page('/employer/work')
    assert.lengthOf(now.engagements, 0)
    const ended = await team.page('/employer/work?show=ended')
    assert.lengthOf(ended.engagements, 1)
  })

  test('removed only as long as there is no time in it', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const set = await engaged()
    const team = as(client, set.owner)
    const url = `/employer/work/${set.engagement.id}`
    await saveWeek(set.engagement.id, set.contractor, LAST_WEEK, typed(LAST_WEEK, '1'), false)
    const refused = await team.delete(url)
    assert.include(String(refused.flashMessage('error')), 'End the engagement')
    await saveWeek(set.engagement.id, set.contractor, LAST_WEEK, [], false)
    await team.delete(url)
    assert.lengthOf(await Engagement.all(), 0)
    mails.assertQueued(EngagementUpdateNotification, ({ subject }) => subject.includes('removed'))
  })
})

test.group('Timesheets: corrections', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('what was approved stays, the difference is approved as well', async ({
    client,
    assert,
  }) => {
    const set = await engaged()
    const { engagement, contractor } = set
    const week = `/work/${engagement.id}/weeks/${LAST_WEEK}`
    const correct = (times: string[], reason = 'Typing error', submit = true) =>
      as(client, contractor).put(`${week}/correction`, {
        days: typed(LAST_WEEK, ...times),
        reason,
        submit,
      })
    const early = await correct(['5'])
    assert.include(String(early.flashMessage('error')), 'not approved')

    const first = await approve(set, await submitted(set, LAST_WEEK, '7:35', '7:35'))
    const nothing = await correct(['7:35', '7:35'])
    assert.include(String(nothing.flashMessage('error')), 'nothing to correct')
    const silent = await correct(['5'], '')
    assert.property(problems(silent), 'reason')
    assert.lengthOf(await Timesheet.all(), 1)

    await correct(['7:35', '6:00', '1:00'])
    const correction = await Timesheet.query().where('correction', 1).preload('days').firstOrFail()
    assert.deepEqual(
      correction.days.map(({ day, minutes }) => [day, minutes]),
      [
        [addDays(LAST_WEEK, 1), -95],
        [addDays(LAST_WEEK, 2), 60],
      ]
    )
    const page = await as(client, set.owner).page(`/employer/work/weeks/${correction.id}`)
    assert.equal(page.sheet.correctionReason, 'Typing error')
    assert.deepInclude(page.sheet.days[0], { before: 455, minutes: -95 })

    const approved = await approve(set, correction)
    // 14:35 at 33.30 is 485.625, 15:10 before was 505.05.
    assert.equal(first.amount, 50505)
    assert.equal(first.amount! + approved.amount!, 48563)
    assert.isBelow(approved.amount!, 0)
    assert.deepInclude(await stored(first), { minutes: 910, amount: 50505 })

    // The next one starts from both.
    await correct(['', '', ''])
    const second = await Timesheet.query().where('correction', 2).firstOrFail()
    assert.equal(second.minutes, -875)
    const last = await approve(set, second)
    assert.equal(first.amount! + approved.amount! + last.amount!, 0)
    const { weeks } = await as(client, contractor).page(`/work/${engagement.id}`)
    assert.deepInclude(weeks[1], { minutes: 0, amount: 0, corrected: true })
  })

  test('the company asks for one, the contractor may see it otherwise', async ({
    client,
    assert,
  }) => {
    const set = await engaged()
    const { mails } = mail.fake()
    const sheet = await approve(set, await submitted(set, LAST_WEEK, '8'))
    const team = as(client, set.owner)
    const url = `/employer/work/weeks/${sheet.id}`
    const before = await team.page(url)
    assert.isTrue(before.canAskForCorrection)
    await team.post(`${url}/correction`, { reason: 'We were closed on Monday.' })
    mails.assertQueued(TimesheetDecisionNotification, ({ subject }) =>
      subject.startsWith('Please correct')
    )
    const asked = await Timesheet.query().where('correction', 1).firstOrFail()
    assert.equal(asked.status, 'returned')
    // One at a time.
    const after = await team.page(url)
    assert.isFalse(after.canAskForCorrection)
    const found = await findSheetForCompany(wholeTeam(set.company), sheet.id)
    assert.include(await refusal(askForCorrection(found, set.owner, 'And more')), 'already')

    const me = as(client, set.contractor)
    const week = `/work/${set.engagement.id}/weeks/${LAST_WEEK}`
    const page = await me.page(week)
    assert.equal(page.week.corrections[0].returnReason, 'We were closed on Monday.')
    assert.isTrue(page.week.canCorrect)
    await me.delete(`${week}/correction`)
    const [left, ...none] = await Timesheet.all()
    assert.lengthOf(none, 0)
    assert.deepInclude(left.serialize(), { status: 'approved', minutes: 480 })
  })

  test('more time in a correction counts towards the limit of the week', async ({ assert }) => {
    const set = await engaged({ weeklyLimitMinutes: 480 })
    await approve(set, await submitted(set, LAST_WEEK, '8'))
    const { engagement, contractor, company, owner } = set
    const correct = (time: string) =>
      saveCorrection(engagement.id, contractor, LAST_WEEK, typed(LAST_WEEK, time), 'Late', true)
    const more = await correct('9')
    const found = await findSheetForCompany(wholeTeam(company), more.id)
    const seen = { version: more.version, acceptOverLimit: false }
    assert.include(await refusal(approveSheet(found, owner, seen)), '1:00 hours above')
    await takeBack(engagement.id, contractor, LAST_WEEK)
    const less = await correct('7')
    const approved = await approveSheet(
      await findSheetForCompany(wholeTeam(company), less.id),
      owner,
      {
        version: less.version,
        acceptOverLimit: false,
      }
    )
    assert.equal(approved.minutes, -60)
  })
})

test.group('Timesheets: emails by the clock', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  const inMinutes = (minutes: number) => DateTime.now().plus({ minutes })

  test('weeks that come in together are one email to the team', async ({ assert }) => {
    const { mails } = mail.fake()
    const set = await engaged()
    await addMember(set.company)
    const second = await engaged({}, { company: set.company, owner: set.owner })
    const other = await engaged()
    await submitted(set, LAST_WEEK, '8')
    await submitted(second, LAST_WEEK, '8')
    await submitted(other, LAST_WEEK, '8')
    await takeBack(other.engagement.id, other.contractor, LAST_WEEK)
    assert.equal(await announceWaitingWeeks(inMinutes(30)), 0)
    assert.equal(await announceWaitingWeeks(inMinutes(61)), 1)
    assert.equal(await announceWaitingWeeks(inMinutes(90)), 0)
    mails.assertQueuedCount(TimesheetsWaitingNotification, 1)
    mails.assertQueued(TimesheetsWaitingNotification, ({ subject }) => subject.includes('2 weeks'))
  })

  test('decided before it was sent, there is nothing to say', async ({ assert }) => {
    const set = await engaged()
    const sheet = await submitted(set, LAST_WEEK, '8')
    assert.isNotNull(await TimesheetsWaitingNotification.fromQueue({ companyId: set.company.id }))
    const found = await findSheetForCompany(wholeTeam(set.company), sheet.id)
    await sendBack(found, set.owner, { version: sheet.version, reason: 'No' })
    assert.isNull(await TimesheetsWaitingNotification.fromQueue({ companyId: set.company.id }))
    const { version } = await fresh(sheet)
    const mailed = { timesheetId: sheet.id, version }
    assert.isNotNull(await TimesheetDecisionNotification.fromQueue(mailed))
    await submitted(set, LAST_WEEK, '9')
    assert.isNull(await TimesheetDecisionNotification.fromQueue(mailed))
  })

  test('one reminder on Monday morning for a week that was not submitted', async ({ assert }) => {
    const { mails } = mail.fake()
    const monday = (hour: number) =>
      new Date(`${THIS_WEEK}T${String(hour).padStart(2, '0')}:00:00Z`)
    const open = await engaged()
    const begun = await engaged()
    await saveWeek(begun.engagement.id, begun.contractor, LAST_WEEK, typed(LAST_WEEK, '3'), false)
    const done = await engaged()
    await submitted(done, LAST_WEEK, '8')
    const back = await engaged()
    const sheet = await submitted(back, LAST_WEEK, '8')
    const found = await findSheetForCompany(wholeTeam(back.company), sheet.id)
    await sendBack(found, back.owner, { version: sheet.version, reason: 'Look again' })
    await engaged({ startsOn: THIS_WEEK })

    assert.equal(await remindOfWeeks(monday(8)), 0)
    assert.equal(await remindOfWeeks(monday(9)), 2)
    assert.equal(await remindOfWeeks(monday(10)), 0)
    mails.assertQueuedCount(TimesheetReminderNotification, 2)
    const { remindedFor } = await Engagement.findOrFail(open.engagement.id)
    assert.equal(remindedFor, LAST_WEEK)
    // Submitted before the email left.
    const mailed = { engagementId: begun.engagement.id, monday: LAST_WEEK }
    assert.isNotNull(await TimesheetReminderNotification.fromQueue(mailed))
    await submitted(begun, LAST_WEEK, '3')
    assert.isNull(await TimesheetReminderNotification.fromQueue(mailed))
  })
})

test.group('Timesheets: a deleted account', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('approved hours stay without a name, everything else goes', async ({ client, assert }) => {
    const contractor = await createUser({ fullName: 'Ana Pop' })
    const set = await engaged({}, { contractor })
    const id = set.engagement.id
    const monday = addDays(LAST_WEEK, -7)
    const days = [{ day: monday, time: '8', note: 'Called Ana Pop' }]
    const sheet = await saveWeek(id, contractor, monday, days, true)
    await approve(set, sheet)
    await saveCorrection(id, contractor, monday, typed(monday, '7'), 'I, Ana, was wrong', true)
    const correction = await Timesheet.query().where('correction', 1).firstOrFail()
    await approve(set, correction)
    await submitted(set, LAST_WEEK, '8')
    const never = await engaged({}, { contractor })

    await deleteAccount(contractor)
    assert.isNull(await User.find(contractor.id))
    assert.isNull(await Engagement.find(never.engagement.id))
    const kept = await Engagement.query().where('id', id).preload('rates').firstOrFail()
    assert.deepInclude(kept.serialize(), { contractorId: null, title: 'Writer', endsOn: TODAY })
    assert.equal(kept.timeZone, 'UTC')
    const sheets = await Timesheet.query().where('engagement_id', id).orderBy('correction')
    assert.deepEqual(
      sheets.map(({ status, minutes }) => [status, minutes]),
      [
        ['approved', 480],
        ['approved', -60],
      ]
    )
    assert.deepEqual(
      sheets.map((row) => row.correctionReason),
      [null, null]
    )
    const worked = await TimesheetDay.query().whereIn(
      'timesheet_id',
      sheets.map((s) => s.id)
    )
    assert.isTrue(worked.every(({ note, rate }) => note === null && rate === 3330))

    const page = await client
      .get(`/employer/work/weeks/${sheet.id}`)
      .withInertia()
      .loginAs(set.owner)
    page.assertStatus(200)
    assert.notInclude(JSON.stringify(page.inertiaProps), 'Ana')
    assert.isTrue((page.inertiaProps as any).engagement.isGone)
    assert.isFalse((page.inertiaProps as any).canAskForCorrection)
    const change = setRate(id, set.owner, { startsOn: TODAY, rate: 9999 })
    assert.include(await refusal(change), 'deleted their account')
  })
})

test.group('Timesheets: at the same moment', (group) => {
  // Without a transaction around the test: two requests need two connections.
  const made: Set[] = []
  group.each.teardown(async () => {
    for (const { company, owner, contractor, application } of made.splice(0)) {
      await db.from('engagements').where('company_id', company.id).delete()
      await db.from('applications').where('id', application.id).delete()
      await db.from('background_jobs').delete()
      await db.from('companies').where('id', company.id).delete()
      await db.from('users').whereIn('id', [owner.id, contractor.id]).delete()
    }
  })
  const outcome = (work: Promise<unknown>) =>
    work.then(
      () => 'done',
      (error) => {
        if (error instanceof WorkRefused) return 'refused'
        throw error
      }
    )

  test('approving and taking back: one of them wins', async ({ assert }) => {
    const set = await engaged()
    made.push(set)
    for (let round = 0; round < 6; round++) {
      const monday = addDays(LAST_WEEK, -7 * round)
      const sheet = await submitted(set, monday, '8')
      const back = () => outcome(takeBack(set.engagement.id, set.contractor, monday))
      const yes = () => outcome(approve(set, sheet))
      const results = await Promise.all(round % 2 ? [back(), yes()] : [yes(), back()])
      assert.deepEqual([...results].sort(), ['done', 'refused'])
      const after = await fresh(sheet)
      assert.include(['approved', 'draft'], after.status)
      assert.equal(after.amount !== null, after.status === 'approved')
    }
  })

  test('two approvals, two first saves and two starts leave one each', async ({ assert }) => {
    const set = await engaged({ endsOn: TODAY })
    made.push(set)
    const save = () =>
      saveWeek(set.engagement.id, set.contractor, LAST_WEEK, typed(LAST_WEEK, '8'), false)
    await Promise.all([save(), save()])
    assert.lengthOf(await Timesheet.query().where('engagement_id', set.engagement.id), 1)

    const sheet = await submitted(set, LAST_WEEK, '8')
    const approvals = await Promise.all([
      outcome(approve(set, sheet)),
      outcome(approve(set, sheet)),
    ])
    assert.deepEqual(approvals.sort(), ['done', 'refused'])

    const application = await Application.findOrFail(set.application.id)
    const start = () =>
      startEngagement(application, set.owner, {
        title: 'Next',
        currency: 'EUR',
        rate: 100,
        weeklyLimitMinutes: 60,
        startsOn: addDays(TODAY, 1),
        endsOn: null,
      })
    const starts = await Promise.all([outcome(start()), outcome(start())])
    assert.deepEqual(starts.sort(), ['done', 'refused'])
  })

  test('an account that is deleted during an approval', async ({ assert }) => {
    const set = await engaged()
    made.push(set)
    const sheet = await submitted(set, LAST_WEEK, '8')
    const [decided] = await Promise.all([
      outcome(approve(set, sheet)).catch(() => 'gone'),
      deleteAccount(set.contractor),
    ])
    const left = await Timesheet.find(sheet.id)
    assert.equal(left?.status ?? 'gone', decided === 'done' ? 'approved' : 'gone')
  })
})
