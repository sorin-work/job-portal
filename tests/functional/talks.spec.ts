import { mock } from 'node:test'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import type { BaseMail } from '@adonisjs/mail'
import mail from '@adonisjs/mail/services/main'
import type { ApiClient } from '@japa/api-client'
import AuditLog from '#models/audit_log'
import CandidatePreference from '#models/candidate_preference'
import type Company from '#models/company'
import Talk from '#models/talk'
import type User from '#models/user'
import { calendarTime } from '#domain/calendar_file'
import { deleteAccount } from '#services/account_deletion'
import { moveApplication } from '#services/pipeline_service'
import { talksOf } from '#services/talk_facts'
import {
  askForOtherTimes,
  cancelTalk,
  closeTalk,
  offerTalk,
  offerTimes,
  pickTime,
  releaseAbsentPeople,
  remindOfTalks,
  updateTalk,
  withdrawTime,
} from '#services/talk_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  drainJobs,
} from '#tests/helpers'

const LINK = 'https://meet.example/room?a=1,2;b'
const DETAILS = { placeKind: 'link', place: LINK, message: null } as const

/** A full hour some days from now, so that no test depends on the time of day. */
const hour = (days: number, hours = 0) =>
  DateTime.utc().startOf('hour').plus({ days, hours }).toJSDate()

async function team(overrides: { name?: string } = {}) {
  const { company, owner } = await createCompany(overrides)
  const job = await createJob(company)
  return { company, owner, job }
}
type Team = Awaited<ReturnType<typeof team>>

/** An applicant who was offered these times by the owner, or by `people`. */
async function offered(from: Team, times = [hour(3), hour(4)], people: User[] = [from.owner]) {
  const candidate = await createUser({ password: 'candidate-password' })
  const application = await createApplication(from.job, candidate)
  const talk = await offerTalk(application.id, {
    ...DETAILS,
    times,
    minutes: 60,
    zone: 'Europe/Berlin',
    people: people.map((person) => person.id),
  })
  return { candidate, application, talk, slots: talk.slots.map((slot) => slot.id) }
}

const pick = (talk: Talk, slotId: number, insteadOf: number | null = null) =>
  pickTime(talk.id, { slotId, insteadOf, zone: 'America/New_York' })

const latest = async (applicationId: number) => {
  const [talk] = await talksOf(applicationId)
  return talk
}
const latestValue = async <Key extends keyof Talk>(applicationId: number, key: Key) => {
  const talk = await latest(applicationId)
  return talk[key]
}

/** What an email says, with its calendar file unfolded. */
async function opened(message: BaseMail) {
  await message.buildWithContents()
  const sent = message.message.toObject().message as any
  const file = (sent.icalEvent?.content as string | undefined)?.replace(/\r\n /g, '')
  const value = (name: string) => file?.match(new RegExp(`^${name}[:;](.*)$`, 'm'))?.[1].trim()
  return {
    to: [sent.to].flat().map((to: any) => to.address ?? to)[0] as string,
    bcc: [sent.bcc ?? []].flat().map((to: any) => to.address ?? to) as string[],
    subject: sent.subject as string,
    text: sent.text as string,
    html: sent.html as string,
    headers: JSON.stringify([sent.subject, sent.headers, sent.to, sent.from, sent.replyTo]),
    file,
    value,
  }
}

/** Collects what is queued from here on. */
function inbox() {
  mail.restore()
  const { mails } = mail.fake()
  const all = async () => {
    const messages = await Promise.all(mails.queued().map(opened))
    mails.clear()
    return messages
  }
  const files = async () => {
    const messages = await all()
    return messages.filter(({ file }) => file)
  }
  return { all, files }
}

type CandidatePage = {
  talk: {
    state: string
    canPick: boolean
    canCancel: boolean
    onHold: boolean
    place: { text: string | null }
    people: string[]
    booked: { id: number } | null
    times: Array<{ id: number }>
    timeZone: string | null
  }
}
async function candidatePage(client: ApiClient, talkId: number, user: User) {
  const page = await client.get(`/talks/${talkId}`).withInertia().loginAs(user)
  page.assertStatus(200)
  return (page.inertiaProps as unknown as CandidatePage).talk
}
const timesFor = async (client: ApiClient, talkId: number, user: User) => {
  const { times } = await candidatePage(client, talkId, user)
  return times
}
const zoneFor = async (client: ApiClient, talkId: number, user: User) => {
  const { timeZone } = await candidatePage(client, talkId, user)
  return timeZone
}

type TeamPage = {
  active: boolean
  applicantZone: string | null
  people: Array<{ id: number; me: boolean }>
  talk: {
    state: string
    asked: boolean
    note: string | null
    times: Array<{ id: number; state: string; takenBy: string[] }>
  } | null
  earlier: object[]
}
async function teamPage(client: ApiClient, applicationId: number, user: User) {
  const page = await client
    .get(`/employer/applications/${applicationId}/talk`)
    .withInertia()
    .loginAs(user)
  page.assertStatus(200)
  return page.inertiaProps as unknown as TeamPage
}

const send = (client: ApiClient, method: 'post' | 'put' | 'delete', url: string, user: User) =>
  client[method](url).withCsrfToken().loginAs(user).redirects(0)

test.group('Talks: offering times', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('the team offers times, and the applicant is told', async ({ client, assert }) => {
    const { job, owner, company } = await team()
    const colleague = await addMember(company)
    const candidate = await createUser()
    const application = await createApplication(job, candidate)
    const post = inbox()
    const day = DateTime.now().plus({ days: 5 }).toISODate()
    const response = await send(
      client,
      'post',
      `/employer/applications/${application.id}/talk`,
      owner
    ).json({
      zone: 'Asia/Kolkata',
      times: [
        { date: day, time: '15:30' },
        { date: day, time: '10:00' },
      ],
      minutes: 45,
      placeKind: 'link',
      place: LINK,
      people: [owner.id, colleague.id],
      message: 'About the team.',
    })
    response.assertHeader('location', `/employer/applications/${application.id}/talk`)

    const talk = await latest(application.id)
    assert.equal(talk.status, 'open')
    assert.deepEqual(
      talk.slots.map((slot) => slot.startsAt.toUTC().toFormat('HH:mm')),
      ['04:30', '10:00']
    )
    assert.equal(talk.slots[0].endsAt.diff(talk.slots[0].startsAt, 'minutes').minutes, 45)
    assert.lengthOf(talk.people, 2)

    const [message, ...others] = await post.all()
    assert.lengthOf(others, 0)
    assert.equal(message.to, candidate.email)
    assert.include(message.text, `/talks/${talk.id}`)
    assert.notInclude(message.html, 'meet.example')
    assert.isUndefined(message.file)

    const entry = await AuditLog.query().where('action', 'talk.offer').firstOrFail()
    assert.equal(entry.subjectId, application.id)

    // Seen from both sides, on every page that mentions it.
    const page = await candidatePage(client, talk.id, candidate)
    assert.lengthOf(page.times, 2)
    assert.isNull(page.place.text)
    const seen = await teamPage(client, application.id, colleague)
    assert.lengthOf(seen.talk!.times, 2)
    for (const [url, user] of [
      ['/applications', candidate],
      [`/applications/${application.id}`, candidate],
      [`/employer/applications/${application.id}`, owner],
    ] as const) {
      const other = await client.get(url).withInertia().loginAs(user)
      other.assertStatus(200)
      assert.notInclude(JSON.stringify(other.inertiaProps), 'meet.example')
    }
  })

  test('nobody else sees or changes a talk', async ({ client, assert }) => {
    const { owner, talk, slots, application, candidate } = await team().then(async (from) => ({
      ...from,
      ...(await offered(from)),
    }))
    const stranger = await createUser()
    const { owner: rival } = await createCompany()
    const base = `/employer/talks/${talk.id}`
    const body = {
      zone: 'UTC',
      times: [{ date: DateTime.now().plus({ days: 9 }).toISODate(), time: '10:00' }],
      placeKind: 'link',
      place: 'https://evil.example/x',
      people: [rival.id],
      minutes: 30,
      slot: slots[0],
    }
    for (const [method, url, user] of [
      ['post', `/talks/${talk.id}/pick`, stranger],
      ['post', `/talks/${talk.id}/cancel`, stranger],
      ['post', `/talks/${talk.id}/none-fits`, stranger],
      ['post', `/employer/applications/${application.id}/talk`, rival],
      ['put', base, rival],
      ['post', `${base}/times`, rival],
      ['delete', `${base}/times/${slots[0]}`, rival],
      ['post', `${base}/cancel`, rival],
    ] as const) {
      const response = await send(client, method, url, user).json(body)
      response.assertStatus(404)
    }
    for (const [url, user] of [
      [`/talks/${talk.id}`, stranger],
      [`/employer/applications/${application.id}/talk`, rival],
    ] as const) {
      const response = await client.get(url).loginAs(user)
      response.assertStatus(404)
    }
    // Each side only through its own door.
    await send(client, 'post', `/talks/${talk.id}/pick`, owner).json(body)
    await send(client, 'post', `${base}/cancel`, candidate)
    const after = await latest(application.id)
    assert.equal(after.status, 'open')
    assert.equal(after.place, LINK)
  })

  test('only colleagues can take part', async ({ client, assert }) => {
    const { job, owner } = await team()
    const { owner: rival } = await createCompany()
    const application = await createApplication(job)
    for (const people of [[], [rival.id], [owner.id, rival.id]]) {
      await send(client, 'post', `/employer/applications/${application.id}/talk`, owner).json({
        zone: 'UTC',
        times: [{ date: DateTime.now().plus({ days: 5 }).toISODate(), time: '10:00' }],
        minutes: 30,
        placeKind: 'link',
        place: LINK,
        people,
      })
      assert.lengthOf(await Talk.all(), 0)
    }
  })

  test('links that are not plain https are refused', async ({ client, assert }) => {
    const { job, owner } = await team()
    const application = await createApplication(job)
    for (const place of [
      'http://meet.example/x',
      'javascript:alert(1)',
      'https://a@evil.example/',
    ]) {
      const response = await send(
        client,
        'post',
        `/employer/applications/${application.id}/talk`,
        owner
      ).json({
        zone: 'UTC',
        times: [{ date: DateTime.now().plus({ days: 5 }).toISODate(), time: '10:00' }],
        minutes: 30,
        placeKind: 'link',
        place,
        people: [owner.id],
      })
      assert.match(JSON.stringify(response.flashMessages()), /"place":.*has to start with https/)
      assert.lengthOf(await Talk.all(), 0)
    }
  })

  test('one talk at a time for an application, and the next after it is over', async ({
    client,
    assert,
  }) => {
    const from = await team()
    const { application, talk, slots } = await offered(from)
    const again = () =>
      offerTalk(application.id, {
        ...DETAILS,
        times: [hour(9)],
        minutes: 30,
        zone: 'UTC',
        people: [from.owner.id],
      })
    await assert.rejects(again, /There is a talk already/)
    await pick(talk, slots[0])
    await assert.rejects(again, /There is a talk already/)
    await db
      .from('talk_slots')
      .where('id', slots[0])
      .update({
        starts_at: hour(-2),
        ends_at: hour(-2, 1),
      })
    await again()
    const page = await teamPage(client, application.id, from.owner)
    assert.equal(page.talk!.state, 'open')
    assert.lengthOf(page.earlier, 1)
  })

  test('nobody is asked about a closed application or a hidden advert', async ({ assert }) => {
    const { job, owner, company } = await team()
    const offer = async (status: 'rejected' | 'new') => {
      const application = await createApplication(job, undefined, status)
      return offerTalk(application.id, {
        ...DETAILS,
        times: [hour(3)],
        minutes: 30,
        zone: 'UTC',
        people: [owner.id],
      })
    }
    await assert.rejects(() => offer('rejected'), /application is closed/)
    await job.merge({ hiddenAt: DateTime.now() }).save()
    await assert.rejects(() => offer('new'), /hidden/)
    await job.merge({ hiddenAt: null }).save()
    await company.merge({ suspendedAt: DateTime.now() }).save()
    await assert.rejects(() => offer('new'), /suspended/)
  })
})

test.group('Talks: summer time', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => {
      mail.restore()
      mock.timers.reset()
    }
  })

  const type = (client: ApiClient, applicationId: number, owner: User, times: object[]) =>
    send(client, 'post', `/employer/applications/${applicationId}/talk`, owner).json({
      zone: 'Europe/Berlin',
      times,
      minutes: 30,
      placeKind: 'phone',
      place: '+49 30 123456',
      people: [owner.id],
    })

  test('an hour that does not exist is refused, the ones around it are kept', async ({
    client,
    assert,
  }) => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2027-03-20T12:00:00Z') })
    const { job, owner } = await team()
    const application = await createApplication(job)
    const refused = await type(client, application.id, owner, [
      { date: '2027-03-27', time: '10:00' },
      { date: '2027-03-28', time: '02:30' },
    ])
    assert.match(JSON.stringify(refused.flashMessages()), /"times\.1":.*no 02:30/)
    assert.lengthOf(await Talk.all(), 0)

    await type(client, application.id, owner, [
      { date: '2027-03-27', time: '10:00' },
      { date: '2027-03-28', time: '10:00' },
    ])
    const { slots } = await latest(application.id)
    assert.deepEqual(
      slots.map((slot) => slot.startsAt.toUTC().toFormat('dd HH:mm')),
      ['27 09:00', '28 08:00']
    )
  })

  test('an hour that comes twice needs a choice, and both are told apart', async ({
    client,
    assert,
  }) => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2027-10-20T12:00:00Z') })
    const { job, owner } = await team()
    const application = await createApplication(job)
    const night = { date: '2027-10-31', time: '02:30' }
    const refused = await type(client, application.id, owner, [night])
    assert.match(JSON.stringify(refused.flashMessages()), /"times\.0":.*comes twice/)
    await type(client, application.id, owner, [
      { ...night, turn: 'second' },
      { ...night, turn: 'first' },
    ])
    const talk = await latest(application.id)
    assert.deepEqual(
      talk.slots.map((slot) => slot.startsAt.toUTC().toFormat('HH:mm')),
      ['00:30', '01:30']
    )
    const post = inbox()
    await pickTime(talk.id, { slotId: talk.slots[1].id, insteadOf: null, zone: 'Europe/Berlin' })
    for (const message of await post.all()) {
      assert.include(message.text, '02:30 to 03:00, Europe/Berlin (GMT+1)')
      assert.equal(message.value('DTSTART'), '20271031T013000Z')
    }
  })
})

test.group('Talks: picking, moving, cancelling', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('both sides get a mail with a calendar file, each in its own time zone', async ({
    client,
    assert,
  }) => {
    const from = await team({ name: 'Acme' })
    const { talk, slots, candidate, application } = await offered(from)
    const post = inbox()
    const response = await send(client, 'post', `/talks/${talk.id}/pick`, candidate).json({
      slot: slots[0],
      zone: 'America/New_York',
    })
    response.assertHeader('location', `/talks/${talk.id}`)

    const messages = await post.all()
    assert.lengthOf(messages, 2)
    const his = messages.find(({ to }) => to === candidate.email)!
    const hers = messages.find(({ to }) => to === from.owner.email)!
    const booked = await latest(application.id)
    assert.equal(booked.status, 'booked')
    for (const message of messages) {
      assert.equal(message.value('METHOD'), 'REQUEST')
      assert.equal(message.value('UID'), booked.uid)
      assert.equal(message.value('SEQUENCE'), '0')
      assert.equal(message.value('DTSTART'), calendarTime(hour(3)))
      assert.equal(message.value('DTEND'), calendarTime(hour(3, 1)))
      assert.equal(message.value('LOCATION'), 'https://meet.example/room?a=1\\,2\\;b')
      assert.notInclude(message.headers, 'meet.example')
      assert.include(message.value('ATTENDEE')!, `mailto:${message.to}`)
    }
    assert.include(his.text, 'America/New York (GMT-')
    assert.include(hers.text, 'Europe/Berlin (GMT+')
    assert.include(his.value('SUMMARY')!, 'Acme')
    assert.include(hers.value('SUMMARY')!, candidate.fullName)
    // Neither learns the address of the other from the file.
    assert.notInclude(his.file!, from.owner.email)
    assert.notInclude(hers.file!, candidate.email)

    const page = await candidatePage(client, talk.id, candidate)
    assert.equal(page.state, 'booked')
    assert.equal(page.place.text, LINK)
    assert.equal(page.timeZone, 'America/New_York')
  })

  test('the times start in the zone of the profile, and the team sees only a shared one', async ({
    client,
    assert,
  }) => {
    const from = await team()
    const { talk, candidate, application } = await offered(from)
    assert.isNull(await zoneFor(client, talk.id, candidate))
    await CandidatePreference.create({ userId: candidate.id, timeZone: 'Asia/Tokyo' })
    assert.equal(await zoneFor(client, talk.id, candidate), 'Asia/Tokyo')
    const page = await teamPage(client, application.id, from.owner)
    assert.isNull(page.applicantZone)
    assert.notInclude(JSON.stringify(page), 'Tokyo')
  })

  test('booking does not move the application', async ({ assert }) => {
    const from = await team()
    const { talk, slots, application } = await offered(from)
    await pick(talk, slots[0])
    await cancelTalk(talk.id, 'candidate')
    await application.refresh()
    assert.equal(application.status, 'new')
    assert.lengthOf(await db.from('application_status_changes').select('id'), 0)
  })

  test('a second click changes nothing, and a second tab does not move the talk', async ({
    assert,
  }) => {
    const { talk, slots, application } = await offered(await team())
    await pick(talk, slots[0])
    const post = inbox()
    assert.equal(await pick(talk, slots[0]), 'same')
    await assert.rejects(() => pick(talk, slots[1]), /picked a time already/)
    assert.lengthOf(await post.all(), 0)
    const after = await latest(application.id)
    assert.equal(after.slotId, slots[0])
    assert.equal(after.revision, 1)
  })

  test('moving keeps the entry in the calendar and frees the old time', async ({ assert }) => {
    const from = await team()
    const { talk, slots, application } = await offered(from)
    const other = await offered(from, [hour(3), hour(6)])
    await pick(talk, slots[0])
    await assert.rejects(() => pick(other.talk, other.slots[0]), /not available any more/)
    const post = inbox()
    await pick(talk, slots[1], slots[0])
    const messages = await post.all()
    assert.lengthOf(messages, 2)
    for (const message of messages) {
      assert.equal(message.value('METHOD'), 'REQUEST')
      assert.equal(message.value('UID'), talk.uid)
      assert.equal(message.value('SEQUENCE'), '1')
      assert.equal(message.value('DTSTART'), calendarTime(hour(4)))
      assert.include(message.subject, 'has a new time')
    }
    assert.equal(await pick(other.talk, other.slots[0]), 'booked')
    // And back is not possible now.
    await assert.rejects(() => pick(talk, slots[0], slots[1]), /not available any more/)
    assert.equal(await latestValue(application.id, 'slotId'), slots[1])
  })

  test('a time that is taken disappears for others, without a word', async ({ client, assert }) => {
    const from = await team()
    const colleague = await addMember(from.company)
    const first = await offered(from, [hour(3), hour(4)], [from.owner, colleague])
    // Half an hour later, so the two only overlap.
    const half = new Date(hour(3).getTime() + 1_800_000)
    const second = await offered(from, [half, hour(3, 1), hour(5)], [colleague])
    await pick(first.talk, first.slots[0])

    const page = await candidatePage(client, second.talk.id, second.candidate)
    assert.deepEqual(
      page.times.map((time) => time.id),
      // Right after the other talk is fine, half an hour into it is not.
      second.slots.slice(1)
    )
    const shown = JSON.stringify(page)
    assert.notInclude(shown, 'taken')
    assert.notInclude(shown, first.candidate.fullName)

    const own = await teamPage(client, second.application.id, from.owner)
    assert.deepEqual(own.talk!.times[0], {
      ...own.talk!.times[0],
      state: 'taken',
      takenBy: [colleague.fullName],
    })
    assert.notInclude(JSON.stringify(own), first.candidate.fullName)

    await cancelTalk(first.talk.id, 'candidate')
    assert.lengthOf(await timesFor(client, second.talk.id, second.candidate), 3)
  })

  test('the team gives a time up and offers others', async ({ client, assert }) => {
    const from = await team()
    const { talk, slots, application, candidate } = await offered(from)
    const day = DateTime.now().plus({ days: 7 }).toISODate()
    const more = (insteadOf?: number) =>
      send(client, 'post', `/employer/talks/${talk.id}/times`, from.owner).json({
        zone: 'UTC',
        times: [{ date: day, time: '10:00' }],
        insteadOf,
      })
    await pick(talk, slots[0])
    // Their page still showed the talk as open.
    await more()
    assert.equal(await latestValue(application.id, 'slotId'), slots[0])

    const post = inbox()
    await more(slots[0])
    const messages = await post.all()
    assert.sameMembers(
      messages.map(({ to }) => to),
      [candidate.email, from.owner.email]
    )
    for (const message of messages) {
      assert.equal(message.value('METHOD'), 'CANCEL')
      assert.equal(message.value('UID'), talk.uid)
      assert.equal(message.value('SEQUENCE'), '1')
      assert.equal(message.value('DTSTART'), calendarTime(hour(3)))
    }
    const open = await latest(application.id)
    assert.equal(open.status, 'open')
    assert.lengthOf(open.slots, 2)
    assert.notInclude(
      open.slots.map((slot) => slot.id),
      slots[0]
    )
    await pick(talk, open.slots[1].id)
    const [again] = await post.all()
    assert.equal(again.value('SEQUENCE'), '2')
    assert.equal(again.value('UID'), talk.uid)
  })

  test('either side cancels, and the file takes the entry out', async ({ client, assert }) => {
    const from = await team()
    for (const by of ['candidate', 'team'] as const) {
      const { talk, slots, candidate, application } = await offered(from, [hour(3)])
      await pick(talk, slots[0])
      const post = inbox()
      if (by === 'team') {
        await send(client, 'post', `/employer/talks/${talk.id}/cancel`, from.owner)
      } else {
        await send(client, 'post', `/talks/${talk.id}/cancel`, candidate).json({
          note: 'Next week?\r\nBcc: x@example.com',
        })
      }
      await cancelTalk(talk.id, by)
      const messages = await post.all()
      assert.lengthOf(messages, 2)
      for (const message of messages) {
        assert.equal(message.value('METHOD'), 'CANCEL')
        assert.equal(message.value('STATUS'), 'CANCELLED')
        assert.equal(message.value('UID'), talk.uid)
        assert.equal(message.value('SEQUENCE'), '1')
        assert.notInclude(message.text, 'Next week?')
      }
      const page = await teamPage(client, application.id, from.owner)
      assert.equal(page.talk!.state, 'cancelled')
      assert.equal(page.talk!.note, by === 'candidate' ? 'Next week?\r\nBcc: x@example.com' : null)
      await assert.rejects(() => pick(talk, slots[0]), /cancelled/)
    }
  })

  test('a no to times on offer is an email without a file', async ({ assert }) => {
    const from = await team()
    const { talk, candidate } = await offered(from)
    const post = inbox()
    await cancelTalk(talk.id, 'candidate')
    const other = await offered(from)
    await post.all()
    await cancelTalk(other.talk.id, 'team')
    const messages = await post.all()
    assert.lengthOf(messages, 1)
    assert.equal(messages[0].to, other.candidate.email)
    assert.notEqual(messages[0].to, candidate.email)
    assert.isUndefined(messages[0].file)
  })

  test('no time suits: the team is asked once, and new times start over', async ({
    client,
    assert,
  }) => {
    const from = await team()
    const { talk, candidate, application } = await offered(from)
    const post = inbox()
    const ask = () =>
      send(client, 'post', `/talks/${talk.id}/none-fits`, candidate).json({ note: 'Mornings' })
    await ask()
    await ask()
    const messages = await post.all()
    assert.lengthOf(messages, 1)
    assert.equal(messages[0].to, from.owner.email)
    assert.notInclude(messages[0].text, 'Mornings')
    const page = await teamPage(client, application.id, from.owner)
    assert.isTrue(page.talk!.asked)
    assert.equal(page.talk!.note, 'Mornings')

    await offerTimes(talk.id, { times: [hour(8)], zone: 'UTC', insteadOf: null })
    const [more] = await post.all()
    assert.equal(more.to, candidate.email)
    assert.include(more.subject, 'More times')
    const again = await teamPage(client, application.id, from.owner)
    assert.isFalse(again.talk!.asked)
  })

  test('a withdrawn time cannot be picked, a picked one not withdrawn', async ({ assert }) => {
    const { talk, slots, application } = await offered(await team())
    await withdrawTime(talk.id, slots[0])
    await withdrawTime(talk.id, slots[0])
    await assert.rejects(() => pick(talk, slots[0]), /not available any more/)
    await pick(talk, slots[1])
    await assert.rejects(() => withdrawTime(talk.id, slots[1]), /has picked this time/)
    assert.lengthOf(await latestValue(application.id, 'slots'), 1)
    // Not even past the service.
    await assert.rejects(
      () => db.transaction((trx) => trx.from('talk_slots').where('id', slots[1]).delete()),
      /talks_slot_foreign/
    )
  })

  test('times of another talk, in the past or within the hour cannot be picked', async ({
    client,
    assert,
  }) => {
    const from = await team()
    const { talk, slots, candidate } = await offered(from)
    const other = await offered(from, [hour(8)])
    await assert.rejects(() => pick(talk, other.slots[0]), /not available any more/)
    for (const minutes of [-30, 30]) {
      const at = DateTime.now().plus({ minutes })
      await db
        .from('talk_slots')
        .where('id', slots[0])
        .update({ starts_at: at.toJSDate(), ends_at: at.plus({ hours: 1 }).toJSDate() })
      assert.lengthOf(await timesFor(client, talk.id, candidate), 1)
      await assert.rejects(() => pick(talk, slots[0]), /not available any more/)
    }
  })

  test('a talk that has started stays as it was', async ({ client, assert }) => {
    const from = await team()
    const { talk, slots, candidate, application } = await offered(from)
    await pick(talk, slots[0])
    const at = DateTime.now().minus({ minutes: 5 })
    await db
      .from('talk_slots')
      .where('id', slots[0])
      .update({ starts_at: at.toJSDate(), ends_at: at.plus({ hours: 1 }).toJSDate() })
    const post = inbox()
    await assert.rejects(() => pick(talk, slots[1], slots[0]), /started/)
    await assert.rejects(() => cancelTalk(talk.id, 'candidate'), /started/)
    await assert.rejects(
      () => offerTimes(talk.id, { times: [hour(9)], zone: 'UTC', insteadOf: slots[0] }),
      /started/
    )
    const page = await candidatePage(client, talk.id, candidate)
    assert.isFalse(page.canPick || page.canCancel)
    await moveApplication(application, 'rejected', from.owner, from.company)
    assert.equal(await latestValue(application.id, 'status'), 'booked')
    assert.lengthOf(await post.files(), 0)
  })

  test('another link or other people reach everybody it concerns', async ({ assert }) => {
    const from = await team()
    const colleague = await addMember(from.company)
    const { talk, slots, candidate } = await offered(from)
    await pick(talk, slots[0])
    const post = inbox()
    const update = (people: User[], place: string, message: string | null = null) =>
      updateTalk(talk.id, {
        placeKind: 'link',
        place,
        message,
        people: people.map((person) => person.id),
      })
    await update([from.owner], LINK, 'Only a word more')
    assert.lengthOf(await post.all(), 0)

    await update([colleague], 'https://meet.example/other')
    const messages = await post.all()
    const byAddress = new Map(messages.map((message) => [message.to, message]))
    assert.sameMembers([...byAddress.keys()], [candidate.email, from.owner.email, colleague.email])
    assert.equal(byAddress.get(candidate.email)!.value('LOCATION'), 'https://meet.example/other')
    assert.equal(byAddress.get(candidate.email)!.value('SEQUENCE'), '1')
    assert.equal(byAddress.get(colleague.email)!.value('METHOD'), 'REQUEST')
    assert.equal(byAddress.get(from.owner.email)!.value('METHOD'), 'CANCEL')

    // The colleague is busy now, and the owner free again.
    const other = await offered(from, [hour(3)], [from.owner])
    await pick(other.talk, other.slots[0])
    await assert.rejects(() => update([from.owner], LINK), /has another talk at this time/)
  })
})

test.group('Talks: when other things change', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('a rejection ends the talk, and taking it back does not bring it back', async ({
    client,
    assert,
  }) => {
    const from = await team()
    const booked = await offered(from, [hour(3)])
    const open = await offered(from, [hour(4)])
    await pick(booked.talk, booked.slots[0])
    const post = inbox()
    for (const { application } of [booked, open]) {
      await moveApplication(application, 'rejected', from.owner, from.company)
    }
    const files = await post.files()
    assert.sameMembers(
      files.map(({ to }) => to),
      [booked.candidate.email, from.owner.email]
    )
    for (const file of files) assert.equal(file.value('METHOD'), 'CANCEL')
    for (const { application, talk, candidate, slots } of [booked, open]) {
      await application.refresh()
      await moveApplication(application, 'reviewing', from.owner, from.company)
      const page = await candidatePage(client, talk.id, candidate)
      assert.equal(page.state, 'cancelled')
      assert.isNull(page.place.text)
      await assert.rejects(() => pick(talk, slots[0]), /cancelled/)
    }
  })

  test('withdrawing the application does the same', async ({ client, assert }) => {
    const from = await team()
    const { talk, slots, candidate, application } = await offered(from)
    await pick(talk, slots[0])
    const post = inbox()
    await send(client, 'post', `/applications/${application.id}/withdraw`, candidate)
    const messages = await post.all()
    assert.lengthOf(
      messages.filter((message) => message.value('METHOD') === 'CANCEL'),
      2
    )
    const after = await latest(application.id)
    assert.equal(after.cancelledBy, 'closed')
    const [{ busy }] = await db.from('talk_people').where('talk_id', talk.id).select('busy')
    assert.isNull(busy)
  })

  test('other stages leave it alone, and somebody hired keeps a booked talk', async ({
    client,
    assert,
  }) => {
    const from = await team()
    const { talk, slots, candidate, application } = await offered(from)
    for (const stage of ['interview', 'offer'] as const) {
      await moveApplication(application, stage, from.owner, from.company)
      assert.lengthOf(await timesFor(client, talk.id, candidate), 2)
    }
    await pick(talk, slots[0])
    await moveApplication(application, 'hired', from.owner, from.company)
    const page = await candidatePage(client, talk.id, candidate)
    assert.equal(page.state, 'booked')
    assert.isFalse(page.canPick)
    assert.isTrue(page.canCancel)
    await assert.rejects(() => pick(talk, slots[1], slots[0]), /closed/)
    await db.transaction((trx) => closeTalk(application.id, 'hired', trx))
    assert.equal(await latestValue(application.id, 'status'), 'booked')
  })

  test('a hidden advert or a suspended company puts it on hold', async ({ client, assert }) => {
    const from = await team()
    const open = await offered(from)
    const booked = await offered(from, [hour(0, 20), hour(6)])
    await pick(booked.talk, booked.slots[0])
    await Talk.query().where('id', booked.talk.id).update({ reminded_at: null })
    const post = inbox()
    for (const hold of ['job', 'company'] as const) {
      if (hold === 'job') await from.job.merge({ hiddenAt: DateTime.now() }).save()
      else await from.company.merge({ suspendedAt: DateTime.now() }).save()

      const page = await candidatePage(client, open.talk.id, open.candidate)
      assert.isTrue(page.onHold)
      assert.lengthOf(page.times, 0)
      await assert.rejects(() => pick(open.talk, open.slots[0]), /hidden or the company/)
      const other = await candidatePage(client, booked.talk.id, booked.candidate)
      assert.isNull(other.place.text)
      assert.isTrue(other.canCancel)
      assert.equal(await remindOfTalks(), 0)
      await assert.rejects(
        () => offerTimes(open.talk.id, { times: [hour(9)], zone: 'UTC', insteadOf: null }),
        /hidden or the company/
      )

      await from.job.merge({ hiddenAt: null }).save()
      await from.company.merge({ suspendedAt: null }).save()
    }
    assert.lengthOf(await post.all(), 0)
    assert.lengthOf(await timesFor(client, open.talk.id, open.candidate), 2)
    assert.equal(await remindOfTalks(), 1)
  })

  test('an advert that ends or is closed changes nothing', async ({ client, assert }) => {
    const from = await team()
    const { talk, slots, candidate } = await offered(from)
    await from.job.merge({ status: 'closed', closedAt: DateTime.now() }).save()
    assert.lengthOf(await timesFor(client, talk.id, candidate), 2)
    await pick(talk, slots[0])
  })

  test('a colleague who leaves is replaced by the others, or the talk is off', async ({
    client,
    assert,
  }) => {
    const from = await team()
    const colleague = await addMember(from.company)
    const together = await offered(from, [hour(3)], [from.owner, colleague])
    const alone = await offered(from, [hour(4)], [colleague])
    const open = await offered(from, [hour(5)], [colleague])
    await pick(together.talk, together.slots[0])
    await pick(alone.talk, alone.slots[0])

    const seat = await db.from('company_members').where('user_id', colleague.id).first()
    const post = inbox()
    await send(client, 'delete', `/employer/company/members/${seat.id}`, from.owner)
    assert.isNull(await db.from('company_members').where('user_id', colleague.id).first())

    const kept = await latest(together.application.id)
    assert.equal(kept.status, 'booked')
    assert.deepEqual(
      kept.people.map((person) => person.id),
      [from.owner.id]
    )
    const off = await latest(alone.application.id)
    assert.equal(off.cancelledBy, 'left')
    const messages = await post.all()
    assert.sameMembers(
      messages.map(({ to }) => to),
      [alone.candidate.email, from.owner.email]
    )
    const his = messages.find(({ to }) => to === alone.candidate.email)!
    assert.equal(his.value('METHOD'), 'CANCEL')

    // Times nobody would keep are not shown, until somebody else takes over.
    assert.lengthOf(await timesFor(client, open.talk.id, open.candidate), 0)
    await assert.rejects(() => pick(open.talk, open.slots[0]), /not available any more/)
    await assert.rejects(
      () => offerTimes(open.talk.id, { times: [hour(9)], zone: 'UTC', insteadOf: null }),
      /Choose first who takes part/
    )
    await updateTalk(open.talk.id, { ...DETAILS, people: [from.owner.id] })
    assert.lengthOf(await timesFor(client, open.talk.id, open.candidate), 1)
    assert.equal(await releaseAbsentPeople(), 0)
  })

  test('the same when they delete their account, or leave by themselves', async ({
    client,
    assert,
  }) => {
    const from = await team()
    for (const way of ['deletes', 'leaves'] as const) {
      const colleague = await addMember(from.company)
      const { talk, slots, application } = await offered(from, [hour(3)], [colleague])
      await pick(talk, slots[0])
      if (way === 'deletes') await deleteAccount(colleague)
      else await send(client, 'post', '/employer/company/leave', colleague)
      assert.equal(await latestValue(application.id, 'cancelledBy'), 'left', way)
    }
  })

  test('somebody whose place ended without a word is found when a time is picked', async ({
    assert,
  }) => {
    const from = await team()
    const colleague = await addMember(from.company)
    const { talk, slots } = await offered(from, [hour(3)], [colleague])
    await db.from('company_members').where('user_id', colleague.id).delete()
    await assert.rejects(() => pick(talk, slots[0]), /not available any more/)
    assert.equal(await releaseAbsentPeople(), 1)
  })

  test('deleting the account deletes the talks and tells the colleagues', async ({ assert }) => {
    const from = await team()
    const { talk, slots, candidate, application } = await offered(from)
    await pick(talk, slots[0])
    const post = inbox()
    await deleteAccount(candidate)
    for (const table of ['talks', 'talk_slots', 'talk_people']) {
      assert.lengthOf(await db.from(table).select('*'), 0, table)
    }
    const [message, ...others] = await post.all()
    assert.lengthOf(others, 0)
    assert.equal(message.to, from.owner.email)
    assert.equal(message.value('METHOD'), 'CANCEL')
    assert.equal(message.value('UID'), talk.uid)
    assert.include(message.text, `/employer/applications/${application.id}/talk`)
    for (const text of [message.text, message.html, message.file!]) {
      assert.notInclude(text, candidate.fullName)
      assert.notInclude(text, candidate.email)
    }
  })
})

test.group('Talks: reminders and the queue', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => {
    mail.restore()
    mock.timers.reset()
  })

  test('one reminder the day before, for the time that holds', async ({ assert }) => {
    mail.fake()
    const from = await team()
    const { talk, slots, candidate } = await offered(from, [hour(2), hour(5)])
    await pick(talk, slots[0])
    const post = inbox()
    assert.equal(await remindOfTalks(), 0, 'not two days before')

    mock.timers.enable({ apis: ['Date'], now: Date.now() + 26 * 3_600_000 })
    assert.deepEqual(
      await Promise.all([remindOfTalks(), remindOfTalks()]).then((n) => n.sort()),
      [0, 1]
    )
    assert.equal(await remindOfTalks(), 0)
    const messages = await post.all()
    assert.sameMembers(
      messages.map(({ to }) => to),
      [candidate.email, from.owner.email]
    )
    for (const message of messages) {
      assert.include(message.subject, 'Reminder')
      assert.include(message.text, LINK)
    }

    // Moved after that: the new time has a reminder of its own.
    await pick(talk, slots[1], slots[0])
    await post.all()
    assert.equal(await remindOfTalks(), 0)
    mock.timers.setTime(Date.now() + 3 * 24 * 3_600_000)
    assert.equal(await remindOfTalks(), 1)
  })

  test('none for a talk that was just booked, cancelled or is over', async ({ assert }) => {
    mail.fake()
    const from = await team()
    const soon = await offered(from, [hour(0, 20)])
    await pick(soon.talk, soon.slots[0])
    assert.equal(await remindOfTalks(), 0)
    const cancelled = await offered(from, [hour(2)])
    await pick(cancelled.talk, cancelled.slots[0])
    await cancelTalk(cancelled.talk.id, 'candidate')
    const late = await offered(from, [hour(2)])
    await pick(late.talk, late.slots[0])
    mock.timers.enable({ apis: ['Date'], now: Date.now() + 49 * 3_600_000 })
    assert.equal(await remindOfTalks(), 0)
  })

  /** Does the waiting work and says to whom which emails went. */
  async function delivered() {
    const { mails } = mail.fake()
    await drainJobs()
    const messages = await Promise.all(mails.sent().map(opened))
    mail.restore()
    return messages
  }

  test('an email that was overtaken by the next change is not sent', async ({ assert }) => {
    const from = await team()
    const { talk, slots, candidate } = await offered(from, [hour(3), hour(4)])
    // The invitation is still waiting when a time is picked, moved and cancelled.
    await pick(talk, slots[0])
    await pick(talk, slots[1], slots[0])
    const moved = await delivered()
    assert.lengthOf(moved, 2)
    for (const message of moved) {
      assert.equal(message.value('SEQUENCE'), '1')
      assert.equal(message.value('DTSTART'), calendarTime(hour(4)))
    }
    await pick(talk, slots[0], slots[1])
    await cancelTalk(talk.id, 'candidate')
    const cancelled = await delivered()
    assert.lengthOf(cancelled, 2)
    for (const message of cancelled) {
      assert.equal(message.value('METHOD'), 'CANCEL')
      assert.equal(message.value('SEQUENCE'), '3')
    }
    assert.include(
      cancelled.map(({ to }) => to),
      candidate.email
    )
  })

  test('a reminder that waited while the talk moved is not sent', async ({ assert }) => {
    const from = await team()
    const { talk, slots } = await offered(from, [hour(2), hour(5)])
    await pick(talk, slots[0])
    await delivered()
    await Talk.query().where('id', talk.id).update({ reminded_at: null })
    mock.timers.enable({ apis: ['Date'], now: Date.now() + 26 * 3_600_000 })
    assert.equal(await remindOfTalks(), 1)
    await pick(talk, slots[1], slots[0])
    const messages = await delivered()
    assert.lengthOf(messages, 2)
    for (const message of messages) assert.notInclude(message.subject, 'Reminder')
  })

  test('the cancellation still goes out when the account is gone, without a name', async ({
    assert,
  }) => {
    const from = await team()
    const { talk, slots, candidate } = await offered(from)
    await pick(talk, slots[0])
    await delivered()
    await deleteAccount(candidate)
    const jobs = await db.from('background_jobs').where('status', 'waiting').select('payload')
    assert.notInclude(JSON.stringify(jobs), candidate.fullName)
    const messages = await delivered()
    assert.deepEqual(
      messages.map(({ to }) => to),
      [from.owner.email]
    )
    assert.equal(messages[0].value('UID'), talk.uid)
  })
})

/**
 * Requests at once need connections of their own, so these tests commit and
 * clean up after themselves.
 */
test.group('Talks: at the same time', (group) => {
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

  async function setup() {
    const from = await team()
    const colleague = await addMember(from.company)
    companies.push(from.company)
    users.push(from.owner, colleague)
    return { from, colleague }
  }
  const outcome = async (work: Promise<unknown>) => {
    try {
      return await work
    } catch (error) {
      return (error as Error).message
    }
  }

  test('two applicants pick the same hour of a colleague: one gets it', async ({ assert }) => {
    const { from, colleague } = await setup()
    for (let round = 0; round < 6; round++) {
      const times = [hour(3 + round)]
      // Listed the other way round, so that they would lock each other out.
      const all = [
        await offered(from, times, [from.owner, colleague]),
        await offered(from, times, [colleague, from.owner]),
        await offered(from, times, [colleague]),
      ]
      users.push(...all.map(({ candidate }) => candidate))
      const results = await Promise.all(all.map(({ talk, slots }) => outcome(pick(talk, slots[0]))))
      const won = results.filter((result) => result === 'booked')
      const lost = results.filter((result) => /not available any more/.test(String(result)))
      assert.lengthOf(won, 1, results.join())
      assert.lengthOf(lost, 2, results.join())
    }
  })

  test('the database refuses two talks at once, whoever asks', async ({ assert }) => {
    const { from } = await setup()
    const [one, two] = [await offered(from), await offered(from)]
    users.push(one.candidate, two.candidate)
    const busy = (talk: Talk, from_: Date, to: Date) =>
      db.rawQuery(`UPDATE talk_people SET busy = tstzrange(?, ?) WHERE talk_id = ?`, [
        from_,
        to,
        talk.id,
      ])
    await busy(one.talk, hour(3), hour(3, 2))
    await assert.rejects(() => busy(two.talk, hour(3, 1), hour(3, 3)), /one_talk_at_a_time/)
    await busy(two.talk, hour(3, 2), hour(3, 3))
  })

  test('a time is picked while the team withdraws it: one of the two happens', async ({
    assert,
  }) => {
    const { from } = await setup()
    for (let round = 0; round < 5; round++) {
      const { talk, slots, candidate, application } = await offered(from, [hour(3 + round)])
      users.push(candidate)
      await Promise.all([outcome(pick(talk, slots[0])), outcome(withdrawTime(talk.id, slots[0]))])
      const after = await latest(application.id)
      if (after.status === 'booked') assert.isNotNull(after.booked)
      else assert.lengthOf(after.slots, 0)
    }
  })

  test('picking, rejecting and cancelling at once leaves nobody booked', async ({ assert }) => {
    const { from } = await setup()
    const { talk, slots, candidate, application } = await offered(from)
    users.push(candidate)
    await Promise.all([
      outcome(pick(talk, slots[0])),
      outcome(moveApplication(application, 'rejected', from.owner, from.company)),
      outcome(askForOtherTimes(talk.id, null)),
    ])
    const after = await latest(application.id)
    assert.equal(after.status, 'cancelled')
    const rows = await db.from('talk_people').where('talk_id', talk.id).whereNotNull('busy')
    assert.lengthOf(rows, 0)
  })

  test('a double click and two of the team make one talk', async ({ client, assert }) => {
    const { from, colleague } = await setup()
    const candidate = await createUser()
    users.push(candidate)
    const application = await createApplication(from.job, candidate)
    const offer = (user: User) =>
      send(client, 'post', `/employer/applications/${application.id}/talk`, user).json({
        zone: 'UTC',
        times: [{ date: DateTime.now().plus({ days: 5 }).toISODate(), time: '10:00' }],
        minutes: 30,
        placeKind: 'link',
        place: LINK,
        people: [user.id],
      })
    await Promise.all([from.owner, from.owner, colleague].map(offer))
    assert.lengthOf(await talksOf(application.id), 1)
  })
})
