import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { ApiClient } from '@japa/api-client'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import AuditLog from '#models/audit_log'
import type Company from '#models/company'
import Project from '#models/project'
import ProjectPerson from '#models/project_person'
import type User from '#models/user'
import WorkCheck from '#models/work_check'
import WorkPiece from '#models/work_piece'
import WorkReview from '#models/work_review'
import WorkReviewer from '#models/work_reviewer'
import WorkReviewsNotification from '#mails/work_reviews_notification'
import { calendarDate } from '#domain/availability'
import { API_SCOPE_KEYS, type ApiScope } from '#domain/public_api'
import { addDays, type PlaceStatus } from '#domain/projects'
import { addDays as addWeekDays, localTime, mondayOf } from '#domain/weeks'
import { FEW_AFTER_PIECES, MIN_REVIEWED, WORK_LIMITS } from '#domain/work_checks'
import { deleteAccount } from '#services/account_deletion'
import { startEngagement } from '#services/engagement_service'
import { issueInvoice, markPaidOutside } from '#services/invoice_service'
import { closeProject, leaveProject } from '#services/project_places'
import { issueToken } from '#services/public_api/tokens'
import { approveSheet, findSheetForCompany, saveWeek } from '#services/timesheet_service'
import { receivePieces, saveWorkCheck } from '#services/work_check_service'
import { tendWorkChecks } from '#services/work_check_upkeep'
import { sendReview } from '#services/work_review_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  removeCommitted,
  wholeTeam,
} from '#tests/helpers'

const today = calendarDate()
const DAY = 86_400_000

const criteria = [
  { name: 'Complete', text: 'Every ship is marked.' },
  { name: 'Exact', text: '' },
]

type Person = { user: User; place: ProjectPerson; name: string }

/** A project with people who have a place, checked in full unless said otherwise. */
async function createWork(
  options: Partial<{
    people: number
    share: number
    secondShare: number
    reviewers: 'people' | 'owner' | 'nobody'
    endsOn: string | null
  }> = {}
) {
  const { company, owner } = await createCompany()
  const job = await createJob(company)
  const project = await Project.create({
    companyId: company.id,
    title: 'Harbour photos',
    description: 'Marking the ships on photos of the harbour.',
    places: 40,
    startsOn: addDays(today, -60),
    endsOn: options.endsOn ?? null,
    skills: [],
    revision: 1,
  })
  const people: Person[] = []
  for (let index = 0; index < (options.people ?? 3); index++) {
    const name = `Person ${String.fromCharCode(65 + index)}`
    const user = await createUser({ fullName: name })
    const application = await createApplication(job, user, 'hired')
    const place = await ProjectPerson.create({
      projectId: project.id,
      candidateId: user.id,
      applicationId: application.id,
      status: 'placed',
      offers: 1,
      unanswered: 0,
    })
    people.push({ user, place, name })
  }
  const reviewers = options.reviewers ?? 'people'
  await saveWorkCheck(project, {
    criteria,
    share: options.share ?? 100,
    secondShare: options.secondShare ?? 0,
    people: reviewers === 'people' ? people.map(({ place }) => place.id) : [],
    colleagues: reviewers === 'owner' ? [owner.id] : [],
  })
  // The draw would be another one in every run.
  await WorkCheck.query().where('project_id', project.id).update({ seed: 'always the same' })
  const base = `/employer/projects/${project.id}/work`
  return { company, owner, job, project, people, base }
}
type Work = Awaited<ReturnType<typeof createWork>>

const pieceOf = (person: Person, id: string) => ({
  id,
  placeId: person.place.id,
  title: `Photo ${id}`,
  text: `What is on ${id}`,
  url: null,
})

const send = ({ project }: Work, person: Person, count: number, now?: Date, prefix = 'x') =>
  receivePieces(
    project.id,
    'api',
    Array.from({ length: count }, (_, index) => pieceOf(person, `${prefix}-${index}`)),
    now
  )

const met = { answer: 'met', remark: null } as const
const notMet = { answer: 'not_met', remark: 'Two ships at the pier are missing.' } as const

/** Writes the open reviews of a project, each by whoever has it. */
async function reviewAll(
  { project }: Work,
  answers: (review: WorkReview) => any = () => [met, met]
) {
  const open = await openIn(project)
  for (const review of open) {
    const who = review.reviewerPersonId
      ? { personId: review.reviewerPersonId }
      : { userId: review.reviewerUserId! }
    const { revision } = await WorkCheck.findByOrFail('projectId', project.id)
    await sendReview(project, who, review.id, { revision, answers: answers(review) })
  }
  return open.length
}

const reviewsIn = (project: Project) =>
  WorkReview.query()
    .whereIn('piece_id', WorkPiece.query().where('project_id', project.id).select('id'))
    .preload('piece')
    .orderBy('id')

const openIn = (project: Project) => reviewsIn(project).whereNull('sent_at')

const drawnIn = async (project: Project) => {
  const rows = await WorkPiece.query().where('project_id', project.id).orderBy('id')
  return rows.filter(({ drawn }) => drawn).map(({ externalId }) => externalId)
}

function as(client: ApiClient, user: User) {
  return {
    page: async (url: string) => {
      const response = await client.get(url).withInertia().loginAs(user)
      response.assertStatus(200)
      return response.inertiaProps as any
    },
    status: async (url: string) => {
      const response = await client.get(url).loginAs(user).redirects(0)
      return response.status()
    },
    send: async (method: 'post' | 'put', url: string, body = {}) =>
      client[method](url).json(body).withCsrfToken().loginAs(user).redirects(0),
  }
}

async function refusal(work: Promise<unknown>): Promise<{ code?: string; message: string }> {
  try {
    await work
  } catch (error) {
    return error as { code?: string; message: string }
  }
  throw new Error('It was not refused')
}

function setup(group: any) {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(async () => {
    await limiter.clear()
    mail.fake()
    return () => mail.restore()
  })
}

/* ------------------------------------------------------------ from a program */

const tokenFor = async ({ company, owner }: Work, scopes: ApiScope[] = ['work:write']) => {
  const { token } = await issueToken(company, owner, { name: 'Tool', scopes, expiresAt: null })
  return token
}

const post = (client: ApiClient, project: { id: number }, token: string, body: object) =>
  client
    .post(`/api/v1/projects/${project.id}/pieces`)
    .header('authorization', `Bearer ${token}`)
    .json(body)

test.group('Work reviews: the API', (group) => {
  setup(group)

  test('pieces come in once, however often they are sent', async ({ client, assert }) => {
    const work = await createWork()
    const token = await tokenFor(work)
    const [ana, ben] = work.people
    const pieces = [
      { id: 'a-1', place_id: ana.place.id, title: 'Photo 1', text: 'Three ships' },
      {
        id: 'b-1',
        application_id: ben.place.applicationId,
        title: 'Photo 2',
        url: 'https://tool.example.com/2',
      },
    ]
    const first = await post(client, work.project, token, { pieces })
    first.assertStatus(200)
    assert.deepEqual(first.body(), {
      data: {
        pieces: [
          { id: 'a-1', result: 'created' },
          { id: 'b-1', result: 'created' },
        ],
      },
    })
    // Whoever did the work may run the program.
    assert.notInclude(JSON.stringify(first.body()), 'drawn')
    const before = await db.from('work_pieces').orderBy('id')
    assert.deepEqual(
      before.map((row) => [row.external_id, row.person_id, row.source]),
      [
        ['a-1', ana.place.id, 'api'],
        ['b-1', ben.place.id, 'api'],
      ]
    )

    const again = await post(client, work.project, token, { pieces: [...pieces, pieces[0]] })
    again.assertStatus(200)
    assert.deepEqual(
      again.body().data.pieces.map((one: any) => one.result),
      ['unchanged', 'unchanged', 'unchanged']
    )
    assert.deepEqual(await db.from('work_pieces').orderBy('id'), before)
    assert.lengthOf(await reviewsIn(work.project), 2)
  })

  test('the same id with other content is refused, and nothing of the request stays', async ({
    client,
    assert,
  }) => {
    const work = await createWork()
    const token = await tokenFor(work)
    const piece = { id: 'a-1', place_id: work.people[0].place.id, title: 'One', text: 'Text' }
    await post(client, work.project, token, { pieces: [piece] })
    for (const other of [
      { ...piece, text: 'Other' },
      { ...piece, place_id: work.people[1].place.id },
    ]) {
      const response = await post(client, work.project, token, {
        pieces: [{ ...piece, id: 'new' }, other],
      })
      response.assertStatus(409)
      assert.equal(response.body().error.code, 'piece_differs')
      assert.equal(response.body().error.parameter, 'pieces.1.id')
    }
    const rows = await WorkPiece.query().where('project_id', work.project.id)
    assert.deepEqual(
      rows.map(({ externalId, text }) => [externalId, text]),
      [['a-1', 'Text']]
    )
  })

  test('says which piece is wrong and why', async ({ client, assert }) => {
    const work = await createWork()
    const other = await createWork()
    const token = await tokenFor(work)
    const good = { id: 'a', place_id: work.people[0].place.id, title: 'One', text: 'Text' }
    const without = (name: keyof typeof good) => ({ ...good, [name]: undefined })
    for (const [body, parameter] of [
      [{}, 'pieces'],
      [{ pieces: [] }, 'pieces'],
      [{ pieces: [good], share: 100 }, 'share'],
      [{ pieces: [good, { ...good, drawn: true }] }, 'pieces.1.drawn'],
      [{ pieces: [without('id')] }, 'pieces.0.id'],
      [{ pieces: [{ ...good, id: 'x'.repeat(WORK_LIMITS.id + 1) }] }, 'pieces.0.id'],
      [{ pieces: [without('title')] }, 'pieces.0.title'],
      [{ pieces: [{ ...good, title: 'Two\nlines' }] }, 'pieces.0.title'],
      [{ pieces: [without('text')] }, 'pieces.0.text'],
      [{ pieces: [{ ...good, text: 'zero \u0000 byte' }] }, 'pieces.0.text'],
      [{ pieces: [{ ...good, text: 'x'.repeat(WORK_LIMITS.text + 1) }] }, 'pieces.0.text'],
      [{ pieces: [without('place_id')] }, 'pieces.0.place_id'],
      [{ pieces: [{ ...good, application_id: 1 }] }, 'pieces.0.place_id'],
      // Of another company, which looks like one that does not exist.
      [{ pieces: [{ ...good, place_id: other.people[0].place.id }] }, 'pieces.0.place_id'],
      [{ pieces: [{ ...good, place_id: 2_000_000_000 }] }, 'pieces.0.place_id'],
      ...['javascript:alert(1)', 'data:text/html,x', 'ships', 'https://me:secret@x.example'].map(
        (url) => [{ pieces: [{ ...good, url }] }, 'pieces.0.url'] as const
      ),
      [
        {
          pieces: Array.from({ length: WORK_LIMITS.request + 1 }, (_, n) => ({
            ...good,
            id: `${n}`,
          })),
        },
        'pieces',
      ],
    ] as Array<[object, string]>) {
      const response = await post(client, work.project, token, body)
      response.assertStatus(400)
      const { error } = response.body()
      assert.deepEqual([error.code, error.parameter], ['invalid_request', parameter])
    }
    assert.lengthOf(await WorkPiece.all(), 0)
  })

  test('a body that is too large or no JSON', async ({ client, assert }) => {
    const work = await createWork()
    const token = await tokenFor(work)
    const url = `/api/v1/projects/${work.project.id}/pieces`
    const large = await post(client, work.project, token, { pieces: ['x'.repeat(1_100_000)] })
    large.assertStatus(413)
    assert.equal(large.body().error.code, 'too_large')
    const broken = await client
      .post(url)
      .header('authorization', `Bearer ${token}`)
      .header('content-type', 'application/json')
      .setup((request) => {
        request.request.serialize((body) => body).send('{"pieces": [')
      })
    broken.assertStatus(400)
    assert.equal(broken.body().error.code, 'invalid_request')
    const form = await client
      .post(url)
      .header('authorization', `Bearer ${token}`)
      .form({ pieces: 'x' })
    form.assertStatus(400)
    assert.include(form.body().error.message, 'JSON')
  })

  test('needs its own scope, and finds the projects of its company only', async ({
    client,
    assert,
  }) => {
    const work = await createWork()
    const stranger = await createWork()
    const body = {
      pieces: [{ id: 'a', place_id: work.people[0].place.id, title: 'One', text: 'Text' }],
    }
    const reader = await tokenFor(
      work,
      API_SCOPE_KEYS.filter((scope) => scope !== 'work:write')
    )
    const refused = await post(client, work.project, reader, body)
    refused.assertStatus(403)
    assert.equal(refused.body().error.code, 'insufficient_scope')
    const writer = await tokenFor(work)
    const adverts = await client.get('/api/v1/jobs').header('authorization', `Bearer ${writer}`)
    adverts.assertStatus(403)

    const foreign = await post(client, work.project, await tokenFor(stranger), body)
    foreign.assertStatus(404)
    const none = await client.post(`/api/v1/projects/${work.project.id}/pieces`).json(body)
    none.assertStatus(401)
    const signedIn = await client
      .post(`/api/v1/projects/${work.project.id}/pieces`)
      .json(body)
      .loginAs(work.owner)
    signedIn.assertStatus(401)
    await work.company.merge({ suspendedAt: DateTime.now() }).save()
    const suspended = await post(client, work.project, writer, body)
    suspended.assertStatus(403)
    assert.lengthOf(await WorkPiece.all(), 0)
  })

  test('says how the address is used', async ({ client, assert }) => {
    const work = await createWork()
    const token = await tokenFor(work)
    const url = `/api/v1/projects/${work.project.id}/pieces`
    const put = await client.put(url).header('authorization', `Bearer ${token}`)
    put.assertStatus(405)
    put.assertHeader('allow', 'POST')
    assert.include(put.body().error.message, 'Use POST.')
  })

  test('not before there are criteria, and not long after the end', async ({ client, assert }) => {
    const work = await createWork({ endsOn: addDays(today, -20) })
    const token = await tokenFor(work)
    const body = {
      pieces: [{ id: 'a', place_id: work.people[0].place.id, title: 'One', text: 'Text' }],
    }
    const late = await post(client, work.project, token, body)
    late.assertStatus(200)
    await work.project.merge({ endsOn: addDays(today, -40) }).save()
    // The same again changes nothing, whenever it comes.
    const again = await post(client, work.project, token, body)
    again.assertStatus(200)
    const over = await post(client, work.project, token, {
      pieces: [{ ...body.pieces[0], id: 'b' }],
    })
    over.assertStatus(409)
    assert.equal(over.body().error.code, 'project_over')

    await WorkCheck.query().delete()
    const unset = await post(client, work.project, token, body)
    unset.assertStatus(409)
    assert.equal(unset.body().error.code, 'checking_not_set_up')
  })

  test('so many a day and no more', async ({ client, assert }) => {
    const work = await createWork({ reviewers: 'nobody', share: 1 })
    const token = await tokenFor(work)
    const [ana] = work.people
    await db.rawQuery(
      `insert into work_pieces (project_id, person_id, external_id, title, text, fingerprint, source, lot, drawn, second, created_at)
       select ?, ?, 'old-' || n, 'x', 'x', 'x', 'api', 999999, false, false, now() from generate_series(1, ?) n`,
      [work.project.id, ana.place.id, WORK_LIMITS.day]
    )
    const response = await post(client, work.project, token, {
      pieces: [{ id: 'a', place_id: ana.place.id, title: 'One', text: 'Text' }],
    })
    response.assertStatus(429)
    assert.equal(response.body().error.code, 'daily_limit')
    response.assertHeader('retry-after', '3600')
  })
})

/* ---------------------------------------------------------------- from a file */

test.group('Work reviews: a file', (group) => {
  setup(group)

  test('the one to fill in, and back', async ({ client, assert }) => {
    const work = await createWork()
    const { base, owner, people } = work
    const template = await client.get(`${base}/people.csv`).loginAs(owner)
    template.assertStatus(200)
    const [header, ...rows] = template.text().replace('\uFEFF', '').trim().split('\r\n')
    assert.equal(header, 'place,name,id,title,text,link')
    assert.equal(rows[0], `${people[0].place.id},Person A,,,,`)

    const csv = [
      header,
      `${people[0].place.id},Person A,a1,First,Three ships,`,
      rows[1],
      `${people[2].place.id},Person C,c1,Third,,https://tool.example.com/3`,
    ].join('\r\n')
    const upload = () => as(client, owner).send('post', `${base}/file`, { csv })
    const first = await upload()
    first.assertStatus(200)
    assert.deepEqual(first.body(), { created: 2, unchanged: 0 })
    const second = await upload()
    assert.deepEqual(second.body(), { created: 0, unchanged: 2 })
    const stored = await WorkPiece.query().orderBy('id')
    assert.deepEqual(
      stored.map((one) => [one.personId, one.text, one.url]),
      [
        [people[0].place.id, 'Three ships', null],
        [people[2].place.id, null, 'https://tool.example.com/3'],
      ]
    )
    const logs = await AuditLog.query().where('action', 'project.work_file')
    assert.deepEqual(
      logs.map(({ meta }) => meta),
      [{ title: 'Harbour photos', pieces: 2 }]
    )
  })

  test('one wrong piece and nothing is stored', async ({ client, assert }) => {
    const { base, owner, people } = await createWork()
    const upload = async (...rows: string[]) => {
      const csv = ['place,id,title,text,link', ...rows].join('\n')
      const response = await as(client, owner).send('post', `${base}/file`, { csv })
      response.assertStatus(422)
      return response.body()
    }
    const good = `${people[0].place.id},a1,First,Text,`
    const { problems } = await upload(good, ',a2,Second,Text,', '99,,Third,,ftp://x')
    assert.lengthOf(problems, 2)
    assert.include(problems[0], 'Piece 3')
    assert.equal(problems[1], 'Piece 3: The link must be an address with https://.')
    const unsaid = await upload(good, ',a2,Second,,')
    assert.lengthOf(unsaid.problems, 2)
    assert.include(unsaid.problems[0], 'Piece 2 (a2): say whose work it is')
    const nobody = await upload(good, '99999,a2,Second,Text,')
    assert.deepEqual(nobody.problems, [
      'Piece 2 (a2): Nobody has or had this place in the project.',
    ])
    const colon = await as(client, owner).send('post', `${base}/file`, { csv: 'place;id;title' })
    assert.include(colon.body().error, 'commas')
    assert.lengthOf(await WorkPiece.all(), 0)
  })
})

/* ------------------------------------------------------------------ the draw */

test.group('Work reviews: the draw', (group) => {
  setup(group)

  test('chance decides once, and sending again or another share changes nothing', async ({
    assert,
  }) => {
    const work = await createWork({ share: 20 })
    const [ana] = work.people
    await send(work, ana, 100)
    const drawn = await drawnIn(work.project)
    assert.isAbove(drawn.length, 8)
    assert.isBelow(drawn.length, 35)
    await send(work, ana, 100)
    assert.deepEqual(await drawnIn(work.project), drawn)
    await saveWorkCheck(work.project, {
      criteria,
      share: 100,
      secondShare: 100,
      people: work.people.map(({ place }) => place.id),
      colleagues: [],
    })
    await tendWorkChecks()
    assert.deepEqual(await drawnIn(work.project), drawn)
    // What comes from now on follows the new share.
    await send(work, ana, 5, undefined, 'later')
    assert.lengthOf(await drawnIn(work.project), drawn.length + 5)
  })

  test('the same secret draws the same pieces', async ({ assert }) => {
    const first = await createWork({ share: 20 })
    const second = await createWork({ share: 20 })
    await send(first, first.people[0], 60)
    await send(second, second.people[1], 60)
    const drawn = await drawnIn(first.project)
    assert.deepEqual(await drawnIn(second.project), drawn)
    await WorkCheck.query().where('project_id', second.project.id).update({ seed: 'another' })
    await send(second, second.people[1], 60, undefined, 'y')
    const now = await drawnIn(second.project)
    assert.notDeepEqual(
      now.slice(drawn.length).map((id) => id.replace('y', 'x')),
      drawn
    )
  })

  test('somebody with three pieces has all of them looked at, once nothing new comes', async ({
    assert,
  }) => {
    // One in a hundred: chance gives none of these three.
    const work = await createWork({ share: 1 })
    const now = new Date()
    await send(work, work.people[0], 3, now)
    await send(work, work.people[1], 10, now, 'y')
    await tendWorkChecks(new Date(now.getTime() + 6 * DAY))
    assert.lengthOf(await drawnIn(work.project), 0)
    await tendWorkChecks(new Date(now.getTime() + 7 * DAY + 1000))
    const drawn = await drawnIn(work.project)
    assert.lengthOf(
      drawn.filter((id) => id.startsWith('x')),
      3
    )
    // Of ten it is three that nobody could foresee, and not the first ones.
    const theirs = drawn.filter((id) => id.startsWith('y'))
    assert.lengthOf(theirs, 3)
    assert.notDeepEqual(theirs, ['y-0', 'y-1', 'y-2'])
    await tendWorkChecks(new Date(now.getTime() + 20 * DAY))
    assert.deepEqual(await drawnIn(work.project), drawn)
  })

  test('with twenty pieces it is not waited for', async ({ assert }) => {
    const work = await createWork({ share: 1 })
    await send(work, work.people[0], FEW_AFTER_PIECES - 1)
    assert.lengthOf(await drawnIn(work.project), 0)
    await receivePieces(work.project.id, 'api', [pieceOf(work.people[0], 'last')])
    assert.lengthOf(await drawnIn(work.project), 3)
  })
})

/* --------------------------------------------------------------- who reviews */

test.group('Work reviews: who reviews', (group) => {
  setup(group)

  test('nobody their own, two different ones, and not always the same', async ({ assert }) => {
    const work = await createWork({ people: 4, secondShare: 100 })
    for (const [index, person] of work.people.entries()) {
      await send(work, person, 12, undefined, `p${index}`)
    }
    const reviews = await reviewsIn(work.project)
    assert.lengthOf(reviews, 4 * 12 * 2)
    const reviewersOf = new Map<number, Set<number>>()
    const byPiece = new Map<number, number[]>()
    for (const { piece, pieceId, reviewerPersonId } of reviews) {
      assert.isNotNull(reviewerPersonId)
      assert.notEqual(piece.personId, reviewerPersonId)
      byPiece.set(pieceId, [...(byPiece.get(pieceId) ?? []), reviewerPersonId!])
      reviewersOf.set(
        piece.personId,
        (reviewersOf.get(piece.personId) ?? new Set()).add(reviewerPersonId!)
      )
    }
    for (const pair of byPiece.values()) assert.lengthOf(new Set(pair), 2)
    for (const reviewers of reviewersOf.values()) assert.lengthOf(reviewers, 3)
  })

  test('the work of the only reviewer waits for another one', async ({ assert }) => {
    const work = await createWork({ reviewers: 'nobody', secondShare: 100 })
    const [ana, ben, cleo] = work.people
    await send(work, ana, 1)
    const choose = (...people: Person[]) =>
      saveWorkCheck(work.project, {
        criteria,
        share: 100,
        secondShare: 100,
        people: people.map(({ place }) => place.id),
        colleagues: [],
      })
    const reviewers = async () => {
      const reviews = await reviewsIn(work.project)
      return reviews.map(({ reviewerPersonId }) => reviewerPersonId)
    }
    assert.deepEqual(await reviewers(), [null, null])
    await choose(ana)
    assert.deepEqual(await reviewers(), [null, null])
    await choose(ana, ben)
    assert.deepEqual(await reviewers(), [ben.place.id, null])
    await choose(ana, ben, cleo)
    assert.deepEqual(await reviewers(), [ben.place.id, cleo.place.id])
    // Ben does not review any more: his open one is given to somebody else, if there is one.
    await choose(ana, cleo)
    assert.deepEqual(await reviewers(), [null, cleo.place.id])
  })

  test('a colleague who has an account with a place does not get their own work', async ({
    assert,
  }) => {
    const work = await createWork({ people: 1, reviewers: 'owner' })
    // Somebody hired by the house company who is an admin by now.
    await work.people[0].place.merge({ candidateId: work.owner.id }).save()
    await send(work, work.people[0], 2)
    const reviews = await reviewsIn(work.project)
    assert.isTrue(reviews.every(({ reviewerUserId }) => reviewerUserId === null))
  })

  test('only people of this project and colleagues with the right can be chosen', async ({
    client,
    assert,
  }) => {
    const work = await createWork({ reviewers: 'nobody' })
    const other = await createWork()
    const recruiter = await addMember(work.company, 'recruiter')
    const manager = await addMember(work.company, 'hiring_manager')
    const response = await as(client, recruiter).send('put', `${work.base}/settings`, {
      criteria: [{ name: 'Complete', text: '' }],
      share: 10,
      secondShare: 30,
      people: [work.people[0].place.id, other.people[0].place.id],
      colleagues: [recruiter.id, manager.id, other.owner.id, work.people[1].user.id],
    })
    response.assertHeader('location', work.base)
    const rows = await WorkReviewer.query().where('project_id', work.project.id).orderBy('id')
    assert.deepEqual(
      rows.map(({ personId, userId }) => [personId, userId]),
      [
        [work.people[0].place.id, null],
        [null, recruiter.id],
      ]
    )
  })

  test('the settings refuse what cannot be', async ({ client, assert }) => {
    const { base, owner } = await createWork()
    const good = { criteria, share: 10, secondShare: 30 }
    for (const [wrong, field] of [
      [{ criteria: [] }, 'criteria'],
      [{ criteria: [{ name: ' ', text: '' }] }, 'criteria.0.name'],
      [{ criteria: [criteria[0], criteria[0]] }, 'criteria'],
      [{ share: 0 }, 'share'],
      [{ secondShare: 101 }, 'secondShare'],
    ] as const) {
      const response = await as(client, owner).send('put', `${base}/settings`, {
        ...good,
        ...wrong,
      })
      assert.include(Object.keys(response.flashMessage('errorsBag')), field)
    }
    const check = await WorkCheck.query().firstOrFail()
    assert.deepEqual([check.criteria, check.share, check.revision], [criteria, 100, 1])
  })
})

/* ------------------------------------------------------- reviewing and reading */

test.group('Work reviews: a review', (group) => {
  setup(group)

  test('from the piece to the answer of its author', async ({ client, assert }) => {
    const work = await createWork({ people: 2 })
    const [ana, ben] = work.people
    await receivePieces(work.project.id, 'api', [
      { ...pieceOf(ana, 'a-1'), url: 'https://tool.example.com/1' },
    ])
    const [review] = await openIn(work.project)
    assert.equal(review.reviewerPersonId, ben.place.id)

    // Ben sees the work and not whose it is.
    const benUrl = `/project-places/${ben.place.id}/work`
    const list = await as(client, ben.user).page(benUrl)
    assert.deepEqual(list.toReview, [{ id: review.id, title: 'Photo a-1' }])
    const open = await as(client, ben.user).page(`${benUrl}/reviews/${review.id}`)
    assert.deepEqual(open.review.piece, {
      title: 'Photo a-1',
      text: 'What is on a-1',
      url: 'https://tool.example.com/1',
      isCleared: false,
    })
    const shown = JSON.stringify({ ...open, user: undefined })
    assert.notInclude(shown, 'Person A')
    assert.sameMembers(Object.keys(open.review), ['id', 'piece'])

    // Ana does not know that it was drawn.
    const anaUrl = `/project-places/${ana.place.id}/work`
    const before = await as(client, ana.user).page(anaUrl)
    assert.deepEqual(before.reviews, [])
    assert.equal(before.numbers.pieces, 1)
    assert.notInclude(JSON.stringify(before), 'drawn')

    const reviewUrl = `${benUrl}/reviews/${review.id}`
    const answers = [{ answer: 'met' }, { answer: 'not_met', remark: 'Two ships are missing.' }]
    const sent = await as(client, ben.user).send('post', reviewUrl, { revision: 1, answers })
    sent.assertHeader('location', benUrl)
    // A second click changes nothing.
    await as(client, ben.user).send('post', reviewUrl, {
      revision: 1,
      answers: [{ answer: 'met' }, { answer: 'met' }],
    })
    await review.refresh()
    assert.isFalse(review.inOrder)

    const read = await as(client, ana.user).page(anaUrl)
    assert.deepEqual(read.reviews[0].answers, [
      { ...criteria[0], answer: 'met', remark: null },
      { ...criteria[1], answer: 'not_met', remark: 'Two ships are missing.' },
    ])
    const readText = JSON.stringify({ ...read, user: undefined })
    assert.notInclude(readText, 'Person B')
    assert.notInclude(readText, 'reviewer"')

    const answer = (reply: string) =>
      as(client, ana.user).send('post', `${anaUrl}/remarks/${review.id}/answer`, { reply })
    await answer('They are behind the crane.')
    await answer('Something else.')
    await review.refresh()
    assert.equal(review.reply, 'They are behind the crane.')

    const team = await as(client, work.owner).page(`${work.base}/people/${ana.place.id}`)
    assert.equal(team.reviews[0].reviewer, 'Person B')
    assert.equal(team.reviews[0].reply, 'They are behind the crane.')
    const overview = await as(client, work.owner).page(work.base)
    assert.equal(overview.replies[0].name, 'Person A')
  })

  test('what is missing is said, and new criteria have to be read first', async ({
    client,
    assert,
  }) => {
    const work = await createWork({ people: 2 })
    await send(work, work.people[0], 1)
    const [review] = await openIn(work.project)
    const url = `/project-places/${work.people[1].place.id}/work/reviews/${review.id}`
    const submit = (body: object) => as(client, work.people[1].user).send('post', url, body)
    const none = await submit({ revision: 1, answers: [{}, { answer: 'not_met' }] })
    none.assertHeader('location', url)
    const long = await submit({
      revision: 1,
      answers: [{ answer: 'met' }, { answer: 'not_met', remark: 'x'.repeat(2001) }],
    })
    long.assertHeader('location', url)

    await saveWorkCheck(work.project, {
      criteria: [criteria[0]],
      share: 100,
      secondShare: 0,
      people: work.people.map(({ place }) => place.id),
      colleagues: [],
    })
    const old = await submit({ revision: 1, answers: [met, met] })
    assert.include(old.flashMessages().error as string, 'criteria have changed')
    await review.refresh()
    assert.isNull(review.sentAt)
    await submit({ revision: 2, answers: [met] })
    await review.refresh()
    assert.isNotNull(review.sentAt)
  })

  test('a review keeps the criteria it was made with', async ({ client, assert }) => {
    const work = await createWork({ people: 2 })
    await send(work, work.people[0], 1)
    await reviewAll(work)
    await saveWorkCheck(work.project, {
      criteria: [{ name: 'Complete', text: 'And every buoy.' }],
      share: 100,
      secondShare: 0,
      people: [],
      colleagues: [],
    })
    const { reviews, criteria: numbers } = await as(client, work.owner).page(
      `${work.base}/people/${work.people[0].place.id}`
    )
    assert.deepEqual(
      reviews[0].answers.map(({ name, text }: any) => ({ name, text })),
      criteria
    )
    assert.deepEqual(
      numbers.map((one: any) => [one.name, one.isCurrent, one.finding.total]),
      [
        ['Complete', true, 0],
        ['Complete', false, 1],
        ['Exact', false, 1],
      ]
    )
  })

  test('a colleague who still has to review a piece reads neither its author nor the other review', async ({
    client,
    assert,
  }) => {
    const work = await createWork({ people: 2, reviewers: 'nobody', secondShare: 100 })
    const [ana, ben] = work.people
    await send(work, ana, 1)
    await saveWorkCheck(work.project, {
      criteria,
      share: 100,
      secondShare: 100,
      people: [ben.place.id],
      colleagues: [work.owner.id],
    })
    const reviews = await openIn(work.project)
    const first = reviews.find(({ reviewerPersonId }) => reviewerPersonId === ben.place.id)!
    const mine = reviews.find(({ reviewerUserId }) => reviewerUserId === work.owner.id)!
    await sendReview(work.project, { personId: ben.place.id }, first.id, {
      revision: 1,
      answers: [met, notMet],
    })
    await db
      .from('work_reviews')
      .where('id', first.id)
      .update({ reply: 'No.', replied_at: new Date() })

    const owner = as(client, work.owner)
    const page = await owner.page(`${work.base}/reviews/${mine.id}`)
    assert.notInclude(JSON.stringify(page.review), 'missing')
    assert.notInclude(JSON.stringify({ ...page, user: undefined }), 'Person')
    const person = `${work.base}/people/${ana.place.id}`
    const hidden = await owner.page(person)
    assert.deepEqual(hidden.reviews, [])
    const overview = await owner.page(work.base)
    assert.deepEqual(overview.replies, [])
    const colleague = await addMember(work.company)
    const seen = await as(client, colleague).page(person)
    assert.lengthOf(seen.reviews, 1)

    const sent = await owner.send('post', `${work.base}/reviews/${mine.id}`, {
      revision: 1,
      answers: [{ answer: 'met' }, { answer: 'met' }],
    })
    sent.assertHeader('location', work.base)
    const after = await owner.page(person)
    assert.lengthOf(after.reviews, 2)
  })

  test('nobody opens or sends what is not theirs', async ({ client, assert }) => {
    const work = await createWork({ people: 3 })
    const [ana, ben, cleo] = work.people
    await send(work, ana, 1)
    const [review] = await openIn(work.project)
    const reviewer = [ben, cleo].find(({ place }) => place.id === review.reviewerPersonId)!
    const other = reviewer === ben ? cleo : ben
    const body = { revision: 1, answers: [met, met] }
    for (const person of [ana, other]) {
      const url = `/project-places/${person.place.id}/work/reviews/${review.id}`
      assert.equal(await as(client, person.user).status(url), 302)
      const response = await as(client, person.user).send('post', url, body)
      assert.include(response.flashMessages().error as string, 'not yours')
    }
    const theirs = `/project-places/${reviewer.place.id}/work`
    assert.equal(await as(client, ana.user).status(theirs), 404)
    assert.equal(await as(client, ana.user).status(`${theirs}/reviews/${review.id}`), 404)
    // The owner is no reviewer here.
    const owner = await as(client, work.owner).send(
      'post',
      `${work.base}/reviews/${review.id}`,
      body
    )
    assert.include(owner.flashMessages().error as string, 'not yours')
    await review.refresh()
    assert.isNull(review.sentAt)

    await reviewAll(work)
    // Only the author answers, and only at their own place.
    for (const person of [ben, cleo]) {
      const response = await as(client, person.user).send(
        'post',
        `/project-places/${person.place.id}/work/remarks/${review.id}/answer`,
        { reply: 'Mine' }
      )
      response.assertStatus(404)
    }
  })

  test('the pages of the company are for owners and recruiters of it', async ({
    client,
    assert,
  }) => {
    const work = await createWork({ people: 2 })
    await send(work, work.people[0], 1)
    const [review] = await openIn(work.project)
    const pages = [
      work.base,
      `${work.base}/settings`,
      `${work.base}/people.csv`,
      `${work.base}/people/${work.people[0].place.id}`,
    ]
    const recruiter = await addMember(work.company, 'recruiter')
    const { owner: stranger } = await createCompany()
    for (const page of pages) {
      assert.equal(await as(client, recruiter).status(page), 200, page)
      assert.equal(await as(client, stranger).status(page), 404, page)
      for (const role of ['hiring_manager', 'interviewer'] as const) {
        const user = await addMember(work.company, role)
        const response = await client.get(page).loginAs(user)
        response.assertStatus(403)
        assert.notInclude(response.text(), 'Person A')
      }
      assert.equal(await as(client, work.people[0].user).status(page), 403, page)
    }
    for (const [method, path] of [
      ['put', '/settings'],
      ['post', '/file'],
      ['post', `/reviews/${review.id}`],
    ] as const) {
      const response = await as(client, stranger).send(method, work.base + path, {
        csv: 'x',
        criteria,
        share: 1,
        secondShare: 1,
      })
      response.assertStatus(404)
    }
    // A person of another project, at the address of this one.
    const other = await createWork()
    const mixed = `${work.base}/people/${other.people[0].place.id}`
    assert.equal(await as(client, work.owner).status(mixed), 404)
  })

  test('without a check there is nothing for a candidate, and a way to set it up', async ({
    client,
    assert,
  }) => {
    const work = await createWork()
    await WorkCheck.query().delete()
    const [ana] = work.people
    const place = await as(client, ana.user).page(`/project-places/${ana.place.id}`)
    assert.isNull(place.workCheck)
    assert.equal(await as(client, ana.user).status(`/project-places/${ana.place.id}/work`), 404)
    const project = await as(client, work.owner).page(`/employer/projects/${work.project.id}`)
    assert.isNull(project.workCheck)
    for (const url of [work.base, `${work.base}/settings`]) {
      const page = await as(client, work.owner).page(url)
      assert.isNull(page.check)
    }
  })
})

/* ---------------------------------------------------------------- the numbers */

test.group('Work reviews: the numbers', (group) => {
  setup(group)

  test('nothing below the least number, and no order by it above', async ({ client, assert }) => {
    const work = await createWork({ people: 3, secondShare: 100 })
    const [ana, ben] = work.people
    // Work of Ana is bad, that of Ben is good.
    await send(work, ana, MIN_REVIEWED, undefined, 'a')
    await send(work, ben, MIN_REVIEWED - 1, undefined, 'b')
    await reviewAll(work, ({ piece }) =>
      piece.personId === ana.place.id ? [met, notMet] : [met, met]
    )

    const owner = as(client, work.owner)
    const page = await owner.page(work.base)
    assert.deepEqual(
      page.people.map((one: any) => one.name),
      ['Person A', 'Person B', 'Person C']
    )
    const [a, b, c] = page.people.map((one: any) => one.numbers)
    assert.include(a.text, `0 of ${MIN_REVIEWED} reviewed pieces are in order, 0%.`)
    assert.isTrue(a.suggestsTalk)
    assert.include(b.text, `${MIN_REVIEWED - 1} pieces reviewed. Too few`)
    assert.notInclude(b.text, '%')
    assert.isNull(c)
    assert.include(page.agreement, 'Two reviewers agreed on 29 of 29 pieces, 100%')
    // Second reviews are not counted twice.
    assert.equal(page.criteria[0].finding.total, 2 * MIN_REVIEWED - 1)
    assert.include(page.criteria[1].agreement, '29 of 29')

    // Their own page says the same.
    const own = await as(client, ana.user).page(`/project-places/${ana.place.id}/work`)
    assert.equal(own.numbers.text, a.text)
    assert.equal(own.agreement, page.agreement)
  })

  test('agreement needs enough pieces that two looked at', async ({ client, assert }) => {
    const work = await createWork({ people: 3, secondShare: 0 })
    await send(work, work.people[0], MIN_REVIEWED)
    await reviewAll(work)
    const { agreement, people } = await as(client, work.owner).page(work.base)
    assert.include(people[0].numbers.text, '100%')
    assert.include(agreement, 'not known yet: no pieces were reviewed twice')
  })
})

/* ------------------------------------------------------- when things change */

test.group('Work reviews: what stays', (group) => {
  setup(group)

  test('the author deletes the account: everything about their work goes', async ({ assert }) => {
    const work = await createWork({ people: 3, secondShare: 100 })
    const [ana, ben] = work.people
    await send(work, ana, 2, undefined, 'a')
    await send(work, ben, 2, undefined, 'b')
    await reviewAll(work, () => [met, notMet])
    await deleteAccount(ana.user)
    const pieces = await WorkPiece.query().where('project_id', work.project.id)
    assert.isTrue(pieces.every(({ personId }) => personId === ben.place.id))
    const reviews = await reviewsIn(work.project)
    assert.lengthOf(reviews, 4)
    // What Ana wrote about the work of Ben stays, without her.
    assert.lengthOf(
      reviews.filter(({ reviewerPersonId }) => reviewerPersonId === null),
      2
    )
    assert.lengthOf(await db.from('work_review_answers'), 8)
    const refused = await refusal(send(work, ana, 1))
    assert.equal(refused.code, 'wrong')
  })

  test('open reviews of somebody who is gone are given to others', async ({ client, assert }) => {
    const work = await createWork({ people: 4 })
    const [ana, ben, cleo] = work.people
    await send(work, ana, 9)
    const of = async (person: Person) => {
      const open = await openIn(work.project)
      return open.filter((one) => one.reviewerPersonId === person.place.id)
    }
    assert.lengthOf(await of(ben), 3)
    await deleteAccount(ben.user)
    const [held] = await of(cleo)
    await leaveProject(cleo.user, cleo.place.id)
    // At once, and not only when the scheduler has come by.
    const cleoUrl = `/project-places/${cleo.place.id}/work`
    const response = await as(client, cleo.user).send('post', `${cleoUrl}/reviews/${held.id}`, {
      revision: 1,
      answers: [met, met],
    })
    response.assertStatus(404)
    await tendWorkChecks()
    const open = await openIn(work.project)
    assert.lengthOf(open, 9)
    assert.isTrue(open.every((one) => one.reviewerPersonId === work.people[3].place.id))
  })

  test('a colleague who leaves, and one who deletes the account', async ({ client, assert }) => {
    const work = await createWork({ people: 1, reviewers: 'nobody' })
    const recruiter = await addMember(work.company, 'recruiter')
    await saveWorkCheck(work.project, {
      criteria,
      share: 100,
      secondShare: 0,
      people: [],
      colleagues: [recruiter.id],
    })
    await send(work, work.people[0], 1)
    await reviewAll(work)
    await send(work, work.people[0], 1, undefined, 'later')
    await db.from('company_members').where('user_id', recruiter.id).delete()
    await tendWorkChecks()
    const [waiting] = await openIn(work.project)
    assert.isNull(waiting.reviewerUserId)
    await deleteAccount(recruiter)
    const { reviews } = await as(client, work.owner).page(
      `${work.base}/people/${work.people[0].place.id}`
    )
    assert.equal(reviews[0].reviewer, 'Somebody who is not here any more')
    assert.lengthOf(await WorkReviewer.all(), 0)
  })

  test('whoever left reads on, answers, and what they finished still comes in', async ({
    client,
    assert,
  }) => {
    const work = await createWork({ people: 2 })
    const [ana] = work.people
    await send(work, ana, 1)
    await db.table('project_events').insert({
      project_id: work.project.id,
      person_id: ana.place.id,
      kind: 'placed',
      created_at: new Date(),
    })
    await leaveProject(ana.user, ana.place.id)
    await send(work, ana, 1, undefined, 'late')
    await reviewAll(work)
    const url = `/project-places/${ana.place.id}/work`
    const { reviews } = await as(client, ana.user).page(url)
    assert.lengthOf(reviews, 2)
    await as(client, ana.user).send('post', `${url}/remarks/${reviews[0].id}/answer`, {
      reply: 'Thank you.',
    })
    const page = await as(client, work.owner).page(work.base)
    assert.equal(page.replies[0].reply, 'Thank you.')
    assert.isTrue(page.people[0].hasLeft)
  })

  test('an offer is no place', async ({ client, assert }) => {
    const work = await createWork({ people: 2 })
    const [ana] = work.people
    for (const status of ['offered', 'declined', 'left'] as PlaceStatus[]) {
      await ana.place.merge({ status, expiresAt: DateTime.now().plus({ days: 1 }) }).save()
      const refused = await refusal(send(work, ana, 1))
      assert.equal(refused.code, 'wrong')
      assert.equal(await as(client, ana.user).status(`/project-places/${ana.place.id}/work`), 404)
    }
  })

  test('closing changes nothing, and after ninety days the texts go', async ({
    client,
    assert,
  }) => {
    const work = await createWork({ people: 3, secondShare: 100 })
    const [ana] = work.people
    const old = new Date(Date.now() - 91 * DAY)
    await send(work, ana, 2, old)
    const [first] = await openIn(work.project)
    await sendReview(work.project, { personId: first.reviewerPersonId! }, first.id, {
      revision: 1,
      answers: [met, notMet],
    })
    await send(work, ana, 1, undefined, 'new')
    await closeProject(work.project, work.owner)
    await tendWorkChecks()
    const pieces = await WorkPiece.query().where('project_id', work.project.id).orderBy('id')
    assert.deepEqual(
      pieces.map(({ text, clearedAt }) => [text, clearedAt === null]),
      [
        [null, false],
        [null, false],
        ['What is on new-0', true],
      ]
    )
    // Reviews without the text to review have ended, what was said stays.
    assert.lengthOf(await openIn(work.project), 2)
    const { reviews } = await as(client, ana.user).page(`/project-places/${ana.place.id}/work`)
    assert.isTrue(reviews[0].piece.isCleared)
    assert.equal(reviews[0].answers[1].remark, notMet.remark)
    // Sent again, it is still the same piece.
    assert.deepEqual(await send(work, ana, 1), [{ id: 'x-0', result: 'unchanged' }])
  })

  test('a copy of the project has the criteria and nobody', async ({ client, assert }) => {
    const work = await createWork({ share: 25 })
    await as(client, work.owner).send('post', `/employer/projects/${work.project.id}/copy`)
    const copy = await Project.query().orderBy('id', 'desc').firstOrFail()
    const check = await WorkCheck.findByOrFail('projectId', copy.id)
    assert.deepEqual([check.criteria, check.share, check.revision], [criteria, 25, 1])
    assert.notEqual(check.seed, 'always the same')
    assert.lengthOf(await WorkReviewer.query().where('project_id', copy.id), 0)
  })

  test('people are told once a day at most', async ({ assert }) => {
    const { mails } = mail.fake()
    const work = await createWork({ people: 2 })
    const [ana, ben] = work.people
    const told = (person: Person, news: string) =>
      mails.queued(
        (message) =>
          message instanceof WorkReviewsNotification &&
          message.userId === person.user.id &&
          message.toQueue().news === news
      ).length
    const now = new Date()
    const later = (hours: number) => new Date(now.getTime() + hours * 3_600_000)
    await send(work, ana, 3, now)
    await tendWorkChecks(now)
    await tendWorkChecks(now)
    assert.equal(told(ben, 'to_review'), 1)
    assert.equal(told(ana, 'reviewed'), 0)
    await reviewAll(work)
    await tendWorkChecks(later(1))
    assert.equal(told(ana, 'reviewed'), 1)
    await send(work, ana, 2, now, 'more')
    await reviewAll(work)
    await tendWorkChecks(later(2))
    assert.equal(told(ana, 'reviewed'), 1)
    await tendWorkChecks(later(24))
    await tendWorkChecks(later(25))
    assert.equal(told(ana, 'reviewed'), 2)
    assert.equal(told(ben, 'to_review'), 1)
    // Reviewed by the time it would go out.
    const { place } = ben
    assert.isNull(
      await WorkReviewsNotification.fromQueue({ personId: place.id, news: 'to_review' })
    )
  })
})

/* -------------------------------------------------------------------- not pay */

test.group('Work reviews: nothing to do with hours and money', (group) => {
  setup(group)

  test('approving, invoicing and paying work without the tables of the reviews', async ({
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const application = await createApplication(await createJob(company), undefined, 'hired')
    await application.load('candidate')
    const monday = addWeekDays(mondayOf(localTime('UTC').day), -7)
    const engagement = await startEngagement(application, owner, {
      title: 'Marking photos',
      currency: 'EUR',
      rate: 3000,
      weeklyLimitMinutes: 2400,
      startsOn: monday,
      endsOn: null,
    })
    await saveWeek(
      engagement.id,
      application.candidate,
      monday,
      [{ day: monday, time: '8:00', note: '' }],
      true
    )

    // Whatever read or wrote one of them would fail from here on.
    for (const table of TABLES) await db.rawQuery(`alter table ${table} rename to ${table}_away`)
    const team = wholeTeam(company)
    const waiting = await engagement.related('timesheets').query().firstOrFail()
    const sheet = await findSheetForCompany(team, waiting.id)
    await approveSheet(sheet, owner, { version: sheet.version, acceptOverLimit: false })
    const invoice = await issueInvoice(engagement.id, owner, [sheet.id])
    // Eight hours at 30.00.
    assert.equal(invoice.subtotal, 24_000)
    await markPaidOutside(invoice, owner)
    await invoice.refresh()
    assert.equal(invoice.status, 'paid')
  })

  test('no other code knows the tables, the models or the services', async ({ assert }) => {
    const mine = /work_(check|review|piece|file)|Work(Check|Review|Piece)/
    // Where this feature is, and where it hangs on the rest of the app.
    const allowed = [
      'app/controllers/api/work_controller.ts',
      'app/controllers/candidate/project_places_controller.ts',
      'app/controllers/candidate/work_reviews_controller.ts',
      'app/controllers/employer/projects_controller.ts',
      'app/controllers/employer/work_checks_controller.ts',
      'app/controllers/work_reviews_http.ts',
      'app/domain/audit.ts',
      'app/domain/mail_kinds.ts',
      'app/domain/work_file.ts',
      'app/mails/work_reviews_notification.ts',
      'app/models/work_check.ts',
      'app/models/work_piece.ts',
      'app/models/work_review.ts',
      'app/models/work_review_answer.ts',
      'app/models/work_reviewer.ts',
      'app/presenters/work_check_presenter.ts',
      'app/services/mail_queue.ts',
      'app/services/project_service.ts',
      'app/services/public_api/openapi.ts',
      'app/services/work_check_numbers.ts',
      'app/services/work_check_service.ts',
      'app/services/work_check_upkeep.ts',
      'app/services/work_review_service.ts',
      'app/validators/work_checks.ts',
    ]
    const files = await readdir(app.makePath('app'), { recursive: true })
    const found: string[] = []
    for (const file of files.filter((name) => name.endsWith('.ts'))) {
      const text = await readFile(app.makePath(join('app', file)), 'utf8')
      if (mine.test(text)) found.push(`app/${file.replaceAll('\\', '/')}`)
    }
    assert.deepEqual(found.sort(), allowed)
  })
})

const TABLES = [
  'work_checks',
  'work_reviewers',
  'work_pieces',
  'work_reviews',
  'work_review_answers',
]

/* ----------------------------------------------------------- at the same time */

/** These commit, because requests at once need connections of their own. */
test.group('Work reviews: at the same time', (group) => {
  const companies: Company[] = []
  const users: User[] = []
  group.each.setup(async () => {
    await limiter.clear()
    mail.fake()
    return async () => {
      mail.restore()
      await removeCommitted(companies, users)
    }
  })

  async function createRace() {
    const work = await createWork({ people: 3, secondShare: 100 })
    companies.push(work.company)
    users.push(work.owner, ...work.people.map(({ user }) => user))
    return work
  }

  test('the same pieces five times at once are stored once', async ({ client, assert }) => {
    const work = await createRace()
    const token = await tokenFor(work)
    const pieces = Array.from({ length: 20 }, (_, index) => ({
      id: `a-${index}`,
      place_id: work.people[0].place.id,
      title: 'Photo',
      text: 'Ships',
    }))
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => post(client, work.project, token, { pieces }))
    )
    for (const answer of answers) answer.assertStatus(200)
    const created = answers.flatMap((answer) =>
      answer.body().data.pieces.filter((one: any) => one.result === 'created')
    )
    assert.lengthOf(created, 20)
    assert.lengthOf(await WorkPiece.query().where('project_id', work.project.id), 20)
    assert.lengthOf(await reviewsIn(work.project), 40)
  })

  test('sending in while the author deletes the account, and while a colleague does', async ({
    assert,
  }) => {
    const work = await createRace()
    const recruiter = await addMember(work.company)
    users.push(recruiter)
    await saveWorkCheck(work.project, {
      criteria,
      share: 100,
      secondShare: 100,
      people: work.people.map(({ place }) => place.id),
      colleagues: [recruiter.id, work.owner.id],
    })
    const [ana, ben] = work.people
    await send(work, ana, 10, undefined, 'a')
    await send(work, ben, 10, undefined, 'b')
    const results = await Promise.allSettled([
      send(work, ana, 10, undefined, 'c'),
      deleteAccount(ana.user),
      send(work, ben, 10, undefined, 'd'),
      deleteAccount(recruiter),
      tendWorkChecks(),
    ])
    for (const [index, result] of results.entries()) {
      // Only the work of somebody who is gone may be refused.
      if (index === 0 && result.status === 'rejected') assert.equal(result.reason.code, 'wrong')
      else assert.equal(result.status, 'fulfilled', String((result as any).reason))
    }
    await tendWorkChecks()
    const pieces = await WorkPiece.query().where('project_id', work.project.id)
    assert.lengthOf(pieces, 20)
    const open = await openIn(work.project)
    assert.lengthOf(open, 40)
    assert.isTrue(open.every((one) => one.reviewerUserId !== recruiter.id))
  }).timeout(20_000)

  test('a review sent twice at once is one', async ({ assert }) => {
    const work = await createRace()
    await send(work, work.people[0], 1)
    const [review] = await openIn(work.project)
    const once = (answers: any) =>
      sendReview(work.project, { personId: review.reviewerPersonId! }, review.id, {
        revision: 1,
        answers,
      })
    await Promise.all([once([met, met]), once([met, notMet]), once([met, met])])
    assert.lengthOf(await db.from('work_review_answers').where('review_id', review.id), 2)
  })
})
