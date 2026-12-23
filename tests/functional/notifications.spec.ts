import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type Application from '#models/application'
import Company from '#models/company'
import CompanyMember from '#models/company_member'
import type Job from '#models/job'
import Notification from '#models/notification'
import NotificationSetting from '#models/notification_setting'
import type User from '#models/user'
import UserToken from '#models/user_token'
import ApplicationStatusNotification from '#mails/application_status_notification'
import InterviewUpdateNotification from '#mails/interview_update_notification'
import PasswordResetNotification from '#mails/password_reset_notification'
import type { Choices } from '#domain/notification_kinds'
import { deleteAccount } from '#services/account_deletion'
import { insertApplication } from '#services/application_service'
import { tellCompany } from '#services/company_news'
import { saveHouseMail } from '#services/house_service'
import { stopMailUrl } from '#services/links'
import { deleteOldItems, itemsOf, saveChoices } from '#services/notification_service'
import { sendDueSummaries } from '#services/notification_summary_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  drainJobs,
  removeCommitted,
} from '#tests/helpers'

const itemsFor = (user: User) => Notification.query().where('user_id', user.id).orderBy('id')

const page = async (client: ApiClient, path: string, user: User) => {
  const response = await client.get(path).loginAs(user).withInertia()
  response.assertStatus(200)
  return response.inertiaProps as any
}

const send = (client: ApiClient, method: 'post' | 'put', path: string, user: User, data = {}) =>
  client[method](path).json(data).withCsrfToken().loginAs(user).redirects(0)

/** What really goes to the mail server while the queue is worked off. */
async function delivered(during: () => Promise<unknown>) {
  const { transport } = mail.use()
  const real = transport.send
  const sent: Array<{ to: string[]; subject: string; text: string; headers: string }> = []
  transport.send = async (message: any) => {
    const addresses = [message.to ?? [], message.bcc ?? []].flat()
    sent.push({
      to: addresses.map((entry: any) => entry.address ?? entry),
      subject: message.subject,
      text: message.text,
      headers: JSON.stringify(message.headers ?? []),
    })
    return { messageId: message.messageId } as any
  }
  try {
    await during()
  } finally {
    transport.send = real
  }
  return sent
}

async function team(size = 5) {
  const { company, owner } = await createCompany()
  const people = [owner]
  while (people.length < size) people.push(await addMember(company))
  const job = await createJob(company, { title: 'Baker' })
  return { company, job, people }
}

const applied = async (job: Job) => {
  const application = await createApplication(job)
  await db.transaction((trx) => tellCompany({ what: 'application_received' }, application.id, trx))
  return application
}

const choose = (user: User, choices: Choices, zone = 'UTC') => saveChoices(user.id, choices, zone)

/** Everything that is due, also when the clock went back a little since it was added. */
const work = () => drainJobs(DateTime.now().plus({ seconds: 30 }))

/** Tomorrow at noon in UTC: everything of now belongs into the summary by then. */
const tomorrow = () => DateTime.utc().plus({ days: 1 }).set({ hour: 12 })

test.group('Notifications: what an event leads to', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('a team of five that chose nothing: one message to all, and everybody has it at the bell', async ({
    assert,
  }) => {
    const { job, people, company } = await team()
    const sent = await delivered(async () => {
      await applied(job)
      const results = await work()
      assert.deepEqual(
        results.map(({ result }) => result),
        ['sent']
      )
    })
    assert.lengthOf(sent, 1)
    assert.sameMembers(
      sent[0].to,
      people.map(({ email }) => email)
    )
    // One link for all of them cannot be personal.
    assert.notInclude(sent[0].headers, 'List-Unsubscribe')
    assert.include(sent[0].text, '/notifications/settings')
    for (const person of people) {
      const [item, ...more] = await itemsFor(person)
      assert.lengthOf(more, 0)
      assert.deepInclude(item.$attributes, {
        companyId: company.id,
        mail: 'new_application',
        inSummary: false,
        readAt: null,
      })
    }
  })

  test('each of them gets it as they chose', async ({ assert }) => {
    const { job, people } = await team()
    const [now, daily, here, other, both] = people
    await choose(daily, { applications: 'daily' })
    await choose(here, { applications: 'here' })
    await choose(other, { interviews: 'here' })
    await choose(both, { applications: 'here', interviews: 'here' })
    const sent = await delivered(async () => {
      await applied(job)
      await work()
    })
    assert.lengthOf(sent, 1)
    assert.sameMembers(sent[0].to, [now.email, other.email])
    const waits = await Notification.query().where('in_summary', true)
    assert.deepEqual(
      waits.map(({ userId }) => userId),
      [daily.id]
    )
    assert.lengthOf(await Notification.all(), 5)
  })

  test('the first in the address line can be the one who does not want it', async ({ assert }) => {
    const { job, people } = await team(2)
    await choose(people[0], { applications: 'here' })
    const sent = await delivered(async () => {
      await applied(job)
      await work()
    })
    assert.deepEqual(sent[0].to, [people[1].email])
  })

  test('nobody wants it at once: nothing goes out and nothing is lost', async ({ assert }) => {
    const { job, people } = await team(2)
    for (const person of people) await choose(person, { applications: 'here' })
    const sent = await delivered(async () => {
      await applied(job)
      const [result] = await work()
      assert.deepInclude(result, { state: 'done', result: 'kept' })
    })
    assert.lengthOf(sent, 0)
    for (const person of people) assert.lengthOf(await itemsFor(person), 1)
  })

  test('mail about the account goes out whatever was chosen, and is not stored', async ({
    assert,
  }) => {
    const user = await createUser()
    await db
      .table('notification_settings')
      .insert({ user_id: user.id, choices: { password_reset: 'here' }, created_at: new Date() })
    const token = await UserToken.issue(user, 'password_reset', 60)
    const sent = await delivered(async () => {
      await mail.sendLater(new PasswordResetNotification(user, token))
      await work()
    })
    assert.lengthOf(sent, 1)
    assert.lengthOf(await itemsFor(user), 0)
  })

  test('a second try after the mail server was away adds nothing', async ({ assert }) => {
    const { job, people } = await team(2)
    await applied(job)
    const { transport } = mail.use()
    const real = transport.send
    transport.send = async () => {
      throw new Error('away')
    }
    await work()
    transport.send = real
    assert.lengthOf(await itemsFor(people[0]), 1)
    const sent = await delivered(() => drainJobs(DateTime.now().plus({ minutes: 2 })))
    assert.lengthOf(sent, 1)
    assert.lengthOf(await itemsFor(people[0]), 1)
  })

  test('an application that is not stored is not told about', async ({ assert }) => {
    const { job } = await team(1)
    const candidate = await createUser()
    const application = { jobId: job.id, profile: null, phone: null, cv: null, coverLetter: null }
    await assert.rejects(() =>
      db.transaction(async (trx) => {
        await insertApplication(candidate, { ...application, preferences: null, answers: [] }, trx)
        assert.lengthOf(await trx.from('background_jobs'), 1)
        throw new Error('something after it')
      })
    )
    assert.lengthOf(await db.from('background_jobs'), 0)
  })

  test('of two items that say the same, the older one goes', async ({ assert }) => {
    const { job, people } = await team(1)
    const application = await createApplication(job)
    for (const event of ['finished', 'finished', 'person'] as const) {
      await mail.sendLater(
        new InterviewUpdateNotification([people[0].email], job.title, application.id, event)
      )
    }
    await delivered(() => work())
    const items = await itemsFor(people[0])
    assert.deepEqual(
      items.map(({ data }) => data.event),
      ['finished', 'person']
    )
  })
})

test.group('Notifications: the bell', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('the number is per person, and opening what it is about is reading it', async ({
    client,
    assert,
  }) => {
    const { job, people } = await team(2)
    const [one, two] = people
    const first = await applied(job)
    await applied(job)
    await delivered(() => work())
    assert.equal(await page(client, '/employer', one).then((props) => props.unread), 2)

    // By whatever way they came to the page.
    const opened = await page(client, `/employer/applications/${first.id}`, one)
    assert.equal(opened.unread, 1)
    assert.equal(await page(client, '/employer', one).then((props) => props.unread), 1)
    assert.equal(await page(client, '/employer', two).then((props) => props.unread), 2)

    const { items, unread } = await page(client, '/notifications', one)
    assert.equal(unread, 1)
    assert.deepEqual(
      items.map((item: any) => [item.text, item.unread]),
      [
        ['New application for Baker', true],
        ['New application for Baker', false],
      ]
    )
    const visitor = await client.get('/').withInertia()
    assert.equal((visitor.inertiaProps as any).unread, 0)
  })

  test('a line leads to its page and is read then; all can be read at once', async ({
    client,
    assert,
  }) => {
    const { job, people } = await team(2)
    const [one, two] = people
    const first = await applied(job)
    await applied(job)
    await applied(job)
    await delivered(() => work())
    const items = await itemsFor(one)
    const response = await client.get(`/notifications/${items[0].id}`).loginAs(one).redirects(0)
    response.assertHeader('location', `/employer/applications/${first.id}`)
    await items[0].refresh()
    assert.isNotNull(items[0].readAt)

    // Only up to what was on the page.
    await send(client, 'post', '/notifications/read', one, { upTo: items[1].id })
    assert.equal(await page(client, '/employer', one).then((props) => props.unread), 1)
    assert.equal(await page(client, '/employer', two).then((props) => props.unread), 3)
  })

  test('somebody else cannot open an item', async ({ client, assert }) => {
    const { job, people } = await team(2)
    await applied(job)
    await delivered(() => work())
    const [item] = await itemsFor(people[0])
    for (const user of [people[1], await createUser()]) {
      const response = await client.get(`/notifications/${item.id}`).loginAs(user).redirects(0)
      response.assertHeader('location', '/notifications')
    }
    await item.refresh()
    assert.isNull(item.readAt)
    const visitor = await client.get(`/notifications/${item.id}`).redirects(0)
    assert.match(visitor.header('location')!, /^\/login\?next=/)
  })

  test('whoever left the company sees nothing of it any more', async ({ client, assert }) => {
    const { job, people, company } = await team(2)
    const [, left] = people
    await applied(job)
    await delivered(() => work())
    const [item] = await itemsFor(left)
    await CompanyMember.query().where({ user_id: left.id, company_id: company.id }).delete()

    const props = await page(client, '/notifications', left)
    assert.deepEqual([props.items, props.unread], [[], 0])
    const response = await client.get(`/notifications/${item.id}`).loginAs(left).redirects(0)
    response.assertHeader('location', '/notifications')

    // Nor what is on its way, nor after joining another one.
    const other = await createCompany()
    await CompanyMember.create({ companyId: other.company.id, userId: left.id, role: 'recruiter' })
    await applied(job)
    await delivered(() => work())
    assert.equal(await page(client, '/notifications', left).then((after) => after.unread), 0)
    assert.lengthOf(await itemsFor(left), 1)
  })

  test('the line says what is so now, and goes with what it was about', async ({
    client,
    assert,
  }) => {
    const { job, people, company } = await team(1)
    const application = await applied(job)
    await delivered(() => work())
    await job.merge({ title: 'Head Baker' }).save()
    const candidate = await application.related('candidate').query().firstOrFail()
    assert.equal(
      await page(client, '/notifications', people[0]).then((props) => props.items[0].text),
      'New application for Head Baker'
    )

    await application.load('job')
    await mail.sendLater(new ApplicationStatusNotification(application, company, 'interview'))
    await delivered(() => work())
    assert.lengthOf(await itemsFor(candidate), 1)

    const stranger = await createUser()
    await createApplication(job, stranger)
    await deleteAccount(stranger)
    assert.lengthOf(await itemsFor(people[0]), 1)
    await deleteAccount(candidate)
    assert.lengthOf(await Notification.all(), 0)
    assert.equal(await page(client, '/employer', people[0]).then((props) => props.unread), 0)
  })

  test('nothing personal is stored', async ({ assert }) => {
    const { job, people } = await team(1)
    const candidate = await createUser({ fullName: 'Ana Secretname', email: 'ana@secret.example' })
    const application = await createApplication(job, candidate)
    await db.transaction((trx) =>
      tellCompany({ what: 'interview', event: 'finished' }, application.id, trx)
    )
    await delivered(() => work())
    const [row] = await db.from('notifications').where('user_id', people[0].id)
    assert.deepEqual(row.data, { applicationId: application.id, event: 'finished' })
    assert.notMatch(JSON.stringify(row), /ecret|Baker|@/)
  })

  test('old items are deleted, and a long list has pages', async ({ client, assert }) => {
    const { job, people } = await team(1)
    const applications: Application[] = []
    for (let i = 0; i < 23; i++) applications.push(await createApplication(job))
    await Notification.createMany(
      applications.map(({ id }) => ({
        userId: people[0].id,
        companyId: job.companyId,
        mail: 'new_application' as const,
        data: { applicationId: id },
        path: `/employer/applications/${id}`,
        reference: `test-${id}`,
      }))
    )
    // Two in the first page say nothing any more: others move up.
    await db
      .from('applications')
      .whereIn('id', [applications[20].id, applications[21].id])
      .update({ anonymised_at: new Date() })
    const first = await page(client, '/notifications', people[0])
    assert.isAtLeast(first.items.length, 20)
    assert.equal(first.unread, 21)
    const { lines } = await itemsOf(people[0], first.items.at(-1).id)
    assert.lengthOf(lines, 21 - first.items.length)

    await Notification.query()
      .where('path', `/employer/applications/${applications[0].id}`)
      .update({ created_at: DateTime.now().minus({ days: 91 }).toJSDate() })
    assert.equal(await deleteOldItems(), 1)
  })
})

test.group('Notifications: the house company', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('what an admin left out is not at the bell, and the rest is as they chose', async ({
    client,
    assert,
  }) => {
    const [muted, quiet, usual] = [
      await createUser({ role: 'admin' }),
      await createUser({ role: 'admin' }),
      await createUser({ role: 'admin' }),
    ]
    const house = await Company.create({ name: 'House', slug: 'house', isHouse: true })
    const job = await createJob(house)
    await saveHouseMail(muted, ['interviews'])
    await choose(quiet, { applications: 'here' })
    const sent = await delivered(async () => {
      await applied(job)
      await work()
    })
    assert.deepEqual(sent[0].to, [usual.email])
    assert.lengthOf(await itemsFor(muted), 0)
    assert.equal(await page(client, '/admin/reports', quiet).then((props) => props.unread), 1)

    // Nobody is left: all of those who left it out get it, as ever.
    await saveHouseMail(quiet, [])
    await saveHouseMail(usual, [])
    const all = await delivered(async () => {
      await applied(job)
      await work()
    })
    assert.sameMembers(all[0].to, [muted.email, usual.email])
    assert.lengthOf(await itemsFor(muted), 1)

    // Not an admin any more, so nothing of it is theirs.
    await usual.merge({ role: 'candidate' }).save()
    assert.equal(await page(client, '/notifications', usual).then((props) => props.unread), 0)
  })
})

test.group('Notifications: the daily summary', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  const summary = (at: DateTime = tomorrow()) =>
    delivered(async () => {
      await sendDueSummaries(at)
      await work()
    })

  test('comes once with what is unread, and leaves out what was read or dealt with', async ({
    client,
    assert,
  }) => {
    const { job, people } = await team(1)
    const [person] = people
    await choose(person, { applications: 'daily', interviews: 'daily' })
    const [read, moved, gone, one, two] = [
      await applied(job),
      await applied(job),
      await applied(job),
      await applied(job),
      await applied(job),
    ]
    await db.transaction((trx) =>
      tellCompany({ what: 'interview', event: 'finished' }, one.id, trx)
    )
    assert.lengthOf(await delivered(() => work()), 0)

    await page(client, `/employer/applications/${read.id}`, person)
    await moved.merge({ status: 'reviewing' }).save()
    await deleteAccount(await gone.related('candidate').query().firstOrFail())

    const sent = await summary()
    assert.lengthOf(sent, 1)
    assert.deepEqual(sent[0].to, [person.email])
    assert.equal(sent[0].subject, 'Your daily summary: 3 unread notifications')
    assert.include(sent[0].text, 'New application for Baker (2 times)')
    assert.include(sent[0].text, 'An interview for Baker is finished')
    assert.include(sent[0].headers, '/notifications/stop/')
    assert.exists(two)

    assert.lengthOf(await summary(), 0)
    assert.lengthOf(await summary(tomorrow().plus({ days: 1 })), 0)
  })

  test('is not sent when everything was read, or read before it is its turn', async ({
    client,
    assert,
  }) => {
    const { job, people } = await team(1)
    const [person] = people
    await choose(person, { applications: 'daily' })
    const application = await applied(job)
    await work()
    await page(client, `/employer/applications/${application.id}`, person)
    assert.equal(await sendDueSummaries(tomorrow()), 0)

    const another = await applied(job)
    await work()
    assert.equal(await sendDueSummaries(tomorrow()), 1)
    await page(client, `/employer/applications/${another.id}`, person)
    const sent = await delivered(async () => {
      const [result] = await work()
      assert.equal(result.result, 'dropped')
    })
    assert.lengthOf(sent, 0)
  })

  test('comes in the morning of the reader', async ({ assert }) => {
    const { job, people } = await team(3)
    const [tokyo, berlin, unknown] = people
    await choose(tokyo, { applications: 'daily' }, 'Asia/Tokyo')
    await choose(berlin, { applications: 'daily' }, 'Europe/Berlin')
    await saveChoices(unknown.id, { applications: 'daily' })
    await applied(job)
    await work()
    // Noon in Berlin on a winter day.
    await Notification.query().update({ created_at: new Date('2027-01-15T11:00:00Z') })
    const at = async (time: string) => {
      const sent = await summary(DateTime.fromISO(time))
      return sent.flatMap(({ to }) => to)
    }
    assert.deepEqual(await at('2027-01-15T22:45:00Z'), [])
    assert.deepEqual(await at('2027-01-15T23:15:00Z'), [tokyo.email])
    assert.deepEqual(await at('2027-01-16T06:45:00Z'), [])
    assert.deepEqual(await at('2027-01-16T07:15:00Z'), [berlin.email])
    assert.deepEqual(await at('2027-01-16T08:15:00Z'), [unknown.email])
  })

  test('uses the time zone of the work preferences when no other is known', async ({ assert }) => {
    const candidate = await createUser()
    await saveChoices(candidate.id, { moves: 'daily' })
    await db.table('candidate_preferences').insert({
      user_id: candidate.id,
      time_zone: 'Asia/Tokyo',
      created_at: new Date(),
    })
    const { company } = await createCompany()
    const application = await createApplication(await createJob(company), candidate)
    await application.load('job')
    await mail.sendLater(new ApplicationStatusNotification(application, company, 'interview'))
    await work()
    await Notification.query().update({ created_at: new Date('2027-01-15T11:00:00Z') })
    assert.lengthOf(await summary(DateTime.fromISO('2027-01-15T22:45:00Z')), 0)
    assert.lengthOf(await summary(DateTime.fromISO('2027-01-15T23:15:00Z')), 1)
  })

  test('what is only wanted here from now on does not come with it', async ({ assert }) => {
    const { job, people } = await team(1)
    await choose(people[0], { applications: 'daily' })
    await applied(job)
    await work()
    await choose(people[0], { applications: 'here' })
    assert.lengthOf(await summary(), 0)
    assert.lengthOf(await itemsFor(people[0]), 1)
  })
})

test.group('Notifications: choosing', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('everybody sees the kinds that concern them', async ({ client, assert }) => {
    const { people, company } = await team(1)
    const kinds = async (user: User) => {
      const props = await page(client, '/notifications/settings', user)
      return props.choices.map((choice: any) => choice.kind)
    }
    assert.include(await kinds(people[0]), 'applications')
    assert.notInclude(await kinds(people[0]), 'moves')
    const candidate = await createUser()
    assert.include(await kinds(candidate), 'moves')
    assert.notInclude(await kinds(candidate), 'applications')
    const props = await page(client, '/notifications/settings', people[0])
    assert.deepEqual(props.company, {
      name: company.name,
      isHouse: false,
      managesIntegrations: true,
    })
    // No choice about news that a role never gets.
    const interviewer = await addMember(company, 'interviewer')
    assert.deepEqual(await kinds(interviewer), ['talks'])
    const manager = await addMember(company, 'hiring_manager')
    assert.include(await kinds(manager), 'applications')
    const visitor = await client.get('/notifications/settings').redirects(0)
    assert.match(visitor.header('location')!, /^\/login\?next=/)
  })

  test('a choice is kept, one that is not offered is refused, and a strange zone does no harm', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    const save = (data: object) => send(client, 'put', '/notifications/settings', user, data)
    await save({ choices: { moves: 'daily', talks: 'here' }, timeZone: 'Europe/Lisbon' })
    await save({ choices: { invitations: 'here', moves: 'now' }, timeZone: 'Mars/Base' })
    const settings = await NotificationSetting.findOrFail(user.id)
    assert.deepEqual(settings.choices, { talks: 'here', invitations: 'here' })
    assert.equal(settings.timeZone, 'Europe/Lisbon')
    await save({ choices: { talks: 'sometimes' } })
    await settings.refresh()
    assert.equal(settings.choices.talks, 'here')
  })

  test('the link in an email asks first, and then turns this kind off without signing in', async ({
    client,
    assert,
  }) => {
    const candidate = await createUser()
    const { company } = await createCompany()
    const application = await createApplication(await createJob(company), candidate)
    await application.load('job')
    const news = () =>
      mail.sendLater(new ApplicationStatusNotification(application, company, 'interview'))
    await news()
    const [sent] = await delivered(() => work())
    const link = sent.text.match(/Stop emails about: Your applications: (\S+)/)![1]
    assert.include(sent.headers, link)

    const path = link.replace(/^https?:\/\/[^/]+/, '')
    const question = await client.get(path).withInertia()
    assert.include((question.inertiaProps as any).what, 'Your applications')
    assert.isNull(await NotificationSetting.find(candidate.id))

    await client.post(path).withCsrfToken().redirects(0)
    await news()
    assert.lengthOf(await delivered(() => work()), 0)
    const settings = await NotificationSetting.findOrFail(candidate.id)
    assert.deepEqual(settings.choices, { moves: 'here' })
  })

  test('a link that was changed does nothing', async ({ client, assert }) => {
    const [mine, other] = [await createUser(), await createUser()]
    const path = stopMailUrl(mine.id, 'moves').replace(/^https?:\/\/[^/]+/, '')
    for (const wrong of [
      path.replace(`/${mine.id}/`, `/${other.id}/`),
      path.replace('/moves', '/invitations'),
      path.replace(/\?.*/, ''),
    ]) {
      const question = await client.get(wrong).withInertia()
      assert.isNull((question.inertiaProps as any).what)
      await client.post(wrong).withCsrfToken().redirects(0)
    }
    assert.lengthOf(await NotificationSetting.all(), 0)
  })

  test('the link in a summary stops the summary and nothing else', async ({ client, assert }) => {
    const user = await createUser()
    await choose(user, { moves: 'daily', invitations: 'here' })
    const path = stopMailUrl(user.id, 'summary').replace(/^https?:\/\/[^/]+/, '')
    await client.post(path).withCsrfToken().redirects(0)
    const settings = await NotificationSetting.findOrFail(user.id)
    assert.deepEqual(settings.choices, { moves: 'here', invitations: 'here' })
  })
})

test.group('Notifications: several at once', (group) => {
  // Without a transaction around the test: they have to see what others commit.
  const companies: Company[] = []
  const users: User[] = []
  group.each.teardown(async () => {
    await db.from('background_jobs').delete()
    await removeCommitted(companies, users)
  })

  test('two schedulers send one summary', async ({ assert }) => {
    const { company, job, people } = await team(1)
    companies.push(company)
    users.push(...people)
    await choose(people[0], { applications: 'daily' })
    const application = await applied(job)
    users.push(await application.related('candidate').query().firstOrFail())
    await work()
    const queued = await Promise.all([1, 2, 3].map(() => sendDueSummaries(tomorrow())))
    assert.equal(
      queued.reduce((sum, count) => sum + count, 0),
      1
    )
    const jobs = await db.from('background_jobs').where('status', 'waiting')
    assert.lengthOf(jobs, 1)
    assert.equal(jobs[0].payload.mail, 'notification_summary')
  })

  test('a summary in which everything is gone does not wait for itself', async ({ assert }) => {
    const { company, job, people } = await team(1)
    companies.push(company)
    users.push(...people)
    await choose(people[0], { applications: 'daily' })
    const application = await applied(job)
    users.push(await application.related('candidate').query().firstOrFail())
    await work()
    await application.merge({ anonymisedAt: DateTime.now() }).save()
    assert.equal(await sendDueSummaries(tomorrow()), 0)
    assert.lengthOf(await itemsFor(people[0]), 0)
  })
})
