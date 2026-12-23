import { test } from '@japa/runner'
import type { Group } from '@japa/runner/core'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import type { ApiClient } from '@japa/api-client'
import type Application from '#models/application'
import AuditLog from '#models/audit_log'
import CandidateProfile from '#models/candidate_profile'
import LlmAssignment from '#models/llm_assignment'
import MeaningSpace from '#models/meaning_space'
import Tag from '#models/tag'
import type Company from '#models/company'
import type Job from '#models/job'
import type User from '#models/user'
import type { Match } from '#domain/matching'
import type { VectorsOverview } from '#domain/meaning'
import { SAMPLE_TEXTS } from '#domain/meaning_samples'
import { makeSnapshot } from '#domain/profile'
import type { TalentCard } from '#domain/talent'
import type { ShortlistRow } from '#presenters/shortlist_presenter'
import { deleteAccount } from '#services/account_deletion'
import { setBudget } from '#services/llm/budget'
import { matchApplication } from '#services/match_service'
import { vectorExtension } from '#services/meaning/spaces'
import { setAgreed, tendVectors } from '#services/meaning/tracking'
import { addExperience, addSkill, loadStructuredProfile } from '#services/profile_service'
import { refreshTalentProfile, switchOff, switchOn } from '#services/talent_service'
import { connectEmbeddings, embeddingServer } from '#tests/embedding_server'
import { createApplication, createCompany, createJob, createUser, drainJobs } from '#tests/helpers'

const PAYMENTS = {
  headline: 'Built payment systems',
  description: 'Card transactions, refunds and invoices for a bank.',
}
const NURSE = {
  headline: 'Hospital nurse',
  description: 'Care for patients on a surgical ward, medication and wounds.',
}
const FINTECH = {
  title: 'Fintech Engineer',
  description: 'You work on billing, the ledger and transfers between banks.',
}
const WAREHOUSE = {
  title: 'Shift Lead',
  description: 'You run the warehouse: parcels, forklifts and lorries at the depot.',
}

/** Somebody who agreed, unless `agreed` is false. */
async function createCandidate(
  work: { headline: string; description: string },
  options: { skills?: string[]; pool?: boolean; agreed?: boolean } = {}
) {
  const user = await createUser({ fullName: 'Casey Secretname' })
  await CandidateProfile.create({
    userId: user.id,
    headline: work.headline,
    summary: 'Secretsummary: I collect stamps.',
    location: 'Secretcity, Netherlands',
    phone: '+31 6 1234 5678',
  })
  for (const name of options.skills ?? []) await addSkill(user.id, { name, years: 3 })
  await addExperience(user.id, {
    title: 'Specialist',
    company: 'Secretfirm BV',
    startMonth: '2020-03',
    description: `${work.description} At Secretfirm.`,
  })
  await refreshTalentProfile(user.id)
  if (options.pool) await switchOn(user)
  if (options.agreed !== false) await setAgreed(user.id, true)
  return user
}

async function createAdvert(
  company: Company,
  work: { title: string; description: string },
  skills: string[] = []
) {
  const job = await createJob(company, work)
  const tags = await Tag.findOrCreateMany(skills)
  await job.related('tags').attach(tags.map((tag) => tag.id))
  return job
}

function send(
  client: ApiClient,
  user: User,
  method: 'post' | 'put' | 'delete',
  url: string,
  body = {}
) {
  return client[method](url).json(body).withCsrfToken().loginAs(user).redirects(0)
}

async function propsOf<T>(client: ApiClient, user: User, url: string) {
  const response = await client.get(url).withInertia().loginAs(user)
  response.assertStatus(200)
  return response.inertiaProps as T
}

type ForYou = {
  hasSkills: boolean
  jobs: Array<{ id: number; match: Match; byMeaning?: true }>
  meaning: { offered: boolean; agreed: boolean }
}
type Pool = {
  candidates: Array<TalentCard & { byMeaning?: true }>
  meta: { total: number; lastPage: number }
  meaning: string
  searchesByMeaning: boolean
}
type List = {
  counts: { applicants: number; pool: number }
  byMeaning: number
  rows: ShortlistRow[]
}

const forYou = (client: ApiClient, user: User) => propsOf<ForYou>(client, user, '/for-you')
const searchPool = (client: ApiClient, user: User, query: string) =>
  propsOf<Pool>(client, user, `/employer/talent?${query}`)
const shortlist = (client: ApiClient, user: User, job: Job, query = '') =>
  propsOf<List>(client, user, `/employer/jobs/${job.id}/shortlist${query}`)
async function overview(client: ApiClient, admin: User) {
  const { vectors } = await propsOf<{ vectors: VectorsOverview }>(client, admin, '/admin/llm')
  return vectors
}

const profileRow = (userId: number, spaceId?: number) =>
  db
    .from('profile_vectors')
    .where('user_id', userId)
    .if(spaceId, (query) => query.where('space_id', spaceId!))
    .first()
const advertRow = (jobId: number) => db.from('job_vectors').where('job_id', jobId).first()

async function stateOf(row: Promise<{ state: string }>) {
  const { state } = await row
  return state
}

async function countPool(client: ApiClient, user: User, query: string) {
  const { meta } = await searchPool(client, user, query)
  return meta.total
}

async function rowsOf(list: Promise<List>) {
  const { rows } = await list
  return rows
}

async function statusOf(response: ReturnType<typeof send>) {
  const answer = await response
  return answer.status()
}

/** A server, and all vectors computed with it. */
async function useVectors(client: ApiClient, dimensions?: number) {
  const server = await embeddingServer(dimensions)
  const connection = await connectEmbeddings(server)
  const admin = await createUser({ role: 'admin' })
  await send(client, admin, 'post', '/admin/llm/vectors')
  await drainJobs()
  const space = await MeaningSpace.findByOrFail('status', 'active')
  return { server, connection, admin, space }
}

function setup(group: Group) {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
}

/** For tests that compare vectors. Shown as skipped where the database cannot. */
function needsPgvector(group: Group) {
  setup(group)
  group.tap((one) =>
    one.skip(
      async () => (await vectorExtension()) !== 'ready',
      'This database server has no pgvector'
    )
  )
}

test.group('Matching by meaning: with or without pgvector', (group) => {
  setup(group)

  test('without a model nothing is asked, offered or stored', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await createAdvert(company, FINTECH)
    const user = await createCandidate(PAYMENTS, { pool: true, agreed: false })

    const page = await forYou(client, user)
    assert.deepEqual(page.meaning, { offered: false, agreed: false })
    assert.deepEqual(page.jobs, [])
    await send(client, user, 'put', '/profile/meaning', { agreed: true })
    assert.isNull(await db.from('meaning_consents').where('user_id', user.id).first())

    const pool = await searchPool(client, owner, 'q=fintech')
    assert.containsSubset(pool, { meaning: 'off', searchesByMeaning: false, candidates: [] })
    assert.equal(await tendVectors(), 0)
    assert.isNull(await MeaningSpace.first())
  })

  test('the page of the models says what is missing', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    const extension = await vectorExtension()
    const before = await overview(client, admin)
    assert.containsSubset(before, { extension, chosen: null, estimate: null, active: null })

    const refused = await send(client, admin, 'post', '/admin/llm/vectors')
    assert.match(String(refused.flashMessage('error')), /Choose a model/)
    const server = await embeddingServer()
    await connectEmbeddings(server)
    const started = await send(client, admin, 'post', '/admin/llm/vectors')
    if (extension === 'missing') {
      assert.match(String(started.flashMessage('error')), /no pgvector/)
      assert.isNull(await MeaningSpace.first())
    } else {
      assert.match(String(started.flashMessage('success')), /Started/)
    }
  })

  test('a server that lost pgvector goes on without', async ({ client, assert }) => {
    // As after going back to an image without it: the vectors are still there.
    const { company, owner } = await createCompany()
    const job = await createAdvert(company, FINTECH, ['Go'])
    const user = await createCandidate(PAYMENTS, { pool: true, skills: ['Go'] })
    const server = await embeddingServer()
    const connection = await connectEmbeddings(server)
    const space = await MeaningSpace.create({
      status: 'active',
      connectionId: connection.id,
      connectionName: connection.name,
      kind: 'openai_compatible',
      baseUrl: connection.baseUrl,
      model: connection.model,
      textVersion: 1,
      dimensions: 2,
      profileFloor: 0,
      profileGood: 1,
      searchFloor: 0,
      searchGood: 1,
    })
    await db.table('job_vectors').insert({
      space_id: space.id,
      job_id: job.id,
      text_hash: 'x',
      state: 'ready',
      embedding: [1, 0],
      updated_at: new Date(),
    })
    // Works in any case; what it shows depends on the database.
    const page = await forYou(client, user)
    assert.equal(page.jobs[0].id, job.id)
    assert.lengthOf(await rowsOf(shortlist(client, owner, job)), 1)
    await searchPool(client, owner, 'q=ledger')
    if ((await vectorExtension()) === 'ready') return
    await tendVectors()
    await drainJobs()
    assert.lengthOf(server.seen, 0)
  })

  test('only candidates choose, and only admins start', async ({ client, assert }) => {
    const { owner } = await createCompany()
    const user = await createUser()
    const guest = await client.put('/profile/meaning').withCsrfToken().redirects(0)
    guest.assertStatus(302)
    assert.equal(
      await statusOf(send(client, owner, 'put', '/profile/meaning', { agreed: true })),
      403
    )
    for (const person of [owner, user]) {
      for (const [method, url] of [
        ['post', '/admin/llm/vectors'],
        ['delete', '/admin/llm/vectors'],
        ['delete', '/admin/llm/vectors/building'],
      ] as const) {
        assert.equal(await statusOf(send(client, person, method, url)), 404)
      }
    }
  })
})

test.group('Matching by meaning: computing vectors', (group) => {
  needsPgvector(group)

  test('the admin sees what a run sends and costs before it starts', async ({ client, assert }) => {
    const { company } = await createCompany()
    await createAdvert(company, FINTECH)
    await createJob(company, { status: 'draft' })
    await createCandidate(PAYMENTS)
    await createCandidate(NURSE, { agreed: false })
    const server = await embeddingServer()
    const connection = await connectEmbeddings(server)
    const admin = await createUser({ role: 'admin' })

    const { estimate } = await overview(client, admin)
    assert.containsSubset(estimate, { adverts: 1, profiles: 1, cost: null })
    assert.isAbove(estimate!.tokens, SAMPLE_TEXTS.join('').length / 4)
    // One dollar for a million tokens.
    await connection.merge({ inputPrice: 1000 }).save()
    const priced = await overview(client, admin)
    assert.isAbove(priced.estimate!.cost!, 0)
    assert.lengthOf(server.seen, 0)

    await send(client, admin, 'post', '/admin/llm/vectors')
    assert.lengthOf(server.seen, 0)
    await drainJobs()
    const after = await overview(client, admin)
    assert.isNull(after.estimate)
    assert.isNull(after.building)
    assert.containsSubset(after.active, {
      model: 'embed-small',
      dimensions: 64,
      problem: null,
      reachable: true,
      counts: { adverts: 1, profiles: 1, waiting: 0, ready: 2, refused: 0 },
    })
    const log = await AuditLog.query().where('action', 'admin.vectors_start')
    assert.lengthOf(log, 1)
  })

  test('only the work of those who agreed is sent', async ({ client, assert }) => {
    const { company } = await createCompany({ name: 'Secretcompany' })
    await createAdvert(company, {
      ...FINTECH,
      description: `${FINTECH.description} Ask hr@secretmail.com.`,
    })
    await createCandidate(PAYMENTS, { pool: true })
    await createCandidate(NURSE, { pool: true, agreed: false })
    const { server } = await useVectors(client)

    const texts = server.texts()
    assert.deepEqual(texts.slice(0, SAMPLE_TEXTS.length), SAMPLE_TEXTS)
    const ours = texts.slice(SAMPLE_TEXTS.length).join('\n')
    assert.lengthOf(texts, SAMPLE_TEXTS.length + 2)
    assert.include(ours, 'billing')
    assert.include(ours, 'Built payment systems')
    assert.notMatch(ours, /secret|casey|nurse|netherlands|2020/i)
  })

  test('a change takes the old vector away at once, and only a change', async ({
    client,
    assert,
  }) => {
    const user = await createCandidate(PAYMENTS)
    const { server } = await useVectors(client)
    const sent = server.texts().length
    const before = await profileRow(user.id)
    assert.equal(before.state, 'ready')

    // Neither the phone nor the text about oneself is in it.
    const page = { fullName: 'Casey Secretname', headline: PAYMENTS.headline }
    await send(client, user, 'put', '/profile', { ...page, summary: 'New', phone: '+31612345679' })
    await drainJobs()
    const same = await profileRow(user.id)
    assert.equal(same.text_hash, before.text_hash)
    assert.lengthOf(server.texts(), sent)

    await send(client, user, 'put', '/profile', { ...page, headline: 'Nurse on a ward' })
    const waiting = await profileRow(user.id)
    assert.containsSubset(waiting, { state: 'waiting', embedding: null })
    assert.notEqual(waiting.text_hash, before.text_hash)
    await drainJobs()
    assert.equal(await stateOf(profileRow(user.id)), 'ready')
    assert.lengthOf(server.texts(), sent + 1)
  })

  test('an answer about an old text is thrown away', async ({ client, assert }) => {
    const user = await createCandidate(PAYMENTS)
    const { server } = await useVectors(client)
    let changed = false
    server.answer = async (request) => {
      if (!changed) {
        changed = true
        await CandidateProfile.query().where('user_id', user.id).update({ headline: 'Third' })
        await refreshTalentProfile(user.id)
      }
      return server.vectors(request)
    }
    await CandidateProfile.query().where('user_id', user.id).update({ headline: 'Second' })
    await refreshTalentProfile(user.id)
    await drainJobs()
    await tendVectors()
    await drainJobs()
    const last = server.texts().slice(-2)
    assert.match(last[0], /^Second/)
    assert.match(last[1], /^Third/)
    assert.equal(await stateOf(profileRow(user.id)), 'ready')
  })

  test('the vector of an advert comes and goes with it', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await useVectors(client)
    const job = await createAdvert(company, FINTECH)
    await tendVectors()
    await drainJobs()
    assert.equal(await stateOf(advertRow(job.id)), 'ready')

    await send(client, owner, 'post', `/employer/jobs/${job.id}/close`)
    assert.isNull(await advertRow(job.id))
    await send(client, owner, 'post', `/employer/jobs/${job.id}/reopen`)
    assert.equal(await stateOf(advertRow(job.id)), 'waiting')
    await drainJobs()
    assert.equal(await stateOf(advertRow(job.id)), 'ready')

    // Nothing says when it runs out; the scheduler looks.
    await job.merge({ expiresAt: DateTime.now().minus({ minutes: 1 }) }).save()
    await tendVectors()
    assert.isNull(await advertRow(job.id))
  })

  test('a no and a deleted account delete the vector', async ({ client, assert }) => {
    const user = await createCandidate(PAYMENTS, { pool: true })
    const other = await createCandidate(NURSE)
    const { admin } = await useVectors(client)
    assert.equal(await stateOf(profileRow(user.id)), 'ready')

    // Leaving the pool is another choice: the vector stays for their own list.
    await switchOff(user)
    assert.equal(await stateOf(profileRow(user.id)), 'ready')

    await send(client, user, 'put', '/profile/meaning', { agreed: false })
    assert.isNull(await profileRow(user.id))
    await tendVectors()
    await drainJobs()
    assert.isNull(await profileRow(user.id))

    await send(client, user, 'put', '/profile/meaning', { agreed: true })
    await drainJobs()
    assert.equal(await stateOf(profileRow(user.id)), 'ready')

    await deleteAccount(other)
    assert.isNull(await profileRow(other.id))
    assert.isNull(await db.from('meaning_consents').where('user_id', other.id).first())

    await send(client, admin, 'delete', '/admin/llm/vectors')
    assert.isNull(await profileRow(user.id))
    assert.isNull(await MeaningSpace.first())
  })

  test('no model for it any more: the scheduler deletes everything', async ({ client, assert }) => {
    const user = await createCandidate(PAYMENTS)
    const { connection } = await useVectors(client)
    // Switched off is a pause.
    await connection.merge({ enabled: false }).save()
    await tendVectors()
    assert.isNotNull(await profileRow(user.id))
    const page = await forYou(client, user)
    assert.isFalse(page.meaning.offered)

    await LlmAssignment.query().where('purpose', 'embedding').delete()
    await tendVectors()
    assert.isNull(await profileRow(user.id))
  })

  test('a new model takes over when all its vectors are there', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createAdvert(company, FINTECH)
    const user = await createCandidate(PAYMENTS)
    const { admin, space: old, server: oldServer } = await useVectors(client)
    const jobIds = async () => {
      const { jobs } = await forYou(client, user)
      return jobs.map(({ id }) => id)
    }
    assert.deepEqual(await jobIds(), [job.id])

    // Vectors of another length: comparing one with an old one would be an error.
    const server = await embeddingServer(96)
    const connection = await connectEmbeddings(server, 'embed-large')
    const before = await overview(client, admin)
    assert.isNotNull(before.estimate)
    assert.deepEqual(await jobIds(), [job.id])

    // It breaks off after the samples.
    let calls = 0
    server.answer = (request) =>
      ++calls === 1 ? server.vectors(request) : { status: 401, error: 'secret text in it' }
    await send(client, admin, 'post', '/admin/llm/vectors')
    await drainJobs()
    const during = await overview(client, admin)
    assert.equal(during.active!.model, 'embed-small')
    assert.equal(during.building!.model, 'embed-large')
    assert.match(during.building!.problem!, /HTTP 401/)
    assert.notInclude(during.building!.problem!, 'secret')
    assert.deepEqual(await jobIds(), [job.id])

    // A profile that changes meanwhile waits in both, and is asked from both models.
    const sentToOld = oldServer.texts().length
    server.answer = server.vectors
    await CandidateProfile.query().where('user_id', user.id).update({ headline: 'Card payments' })
    await refreshTalentProfile(user.id)
    await drainJobs()
    assert.lengthOf(oldServer.texts(), sentToOld + 1)
    assert.equal(await stateOf(profileRow(user.id, old.id)), 'ready')
    assert.deepEqual(await jobIds(), [job.id])

    await send(client, admin, 'post', '/admin/llm/vectors')
    await drainJobs()
    const active = await MeaningSpace.findByOrFail('status', 'active')
    assert.containsSubset(active.serialize(), { model: 'embed-large', dimensions: 96 })
    assert.equal(active.connectionId, connection.id)
    assert.deepEqual(await jobIds(), [job.id])
    await tendVectors()
    assert.lengthOf(await MeaningSpace.all(), 1)
    assert.isNull(await profileRow(user.id, old.id))
  })

  test('two clicks are one run, and stopping keeps what is in use', async ({ client, assert }) => {
    await createCandidate(PAYMENTS)
    const { admin, space } = await useVectors(client)
    await connectEmbeddings(await embeddingServer(), 'embed-next')
    await send(client, admin, 'post', '/admin/llm/vectors')
    await send(client, admin, 'post', '/admin/llm/vectors')
    assert.lengthOf(await MeaningSpace.all(), 2)
    const jobs = await db.from('background_jobs').where({ kind: 'vectors', status: 'waiting' })
    assert.lengthOf(jobs, 1)

    await send(client, admin, 'delete', '/admin/llm/vectors/building')
    const results = await drainJobs()
    assert.equal(results.find(({ kind }) => kind === 'vectors')?.result, 'gone')
    const spaces = await MeaningSpace.all()
    assert.deepEqual(
      spaces.map(({ id }) => id),
      [space.id]
    )
  })

  test('after a failure it waits, and "Try again now" does not', async ({ client, assert }) => {
    await createCandidate(PAYMENTS)
    const server = await embeddingServer()
    server.answer = () => ({ status: 503, error: 'busy' })
    await connectEmbeddings(server)
    const admin = await createUser({ role: 'admin' })
    await send(client, admin, 'post', '/admin/llm/vectors')
    await drainJobs()
    server.answer = server.vectors
    await drainJobs()
    const failed = await overview(client, admin)
    assert.isNotNull(failed.building!.problem)

    await send(client, admin, 'post', '/admin/llm/vectors')
    await drainJobs()
    const { active, building } = await overview(client, admin)
    assert.isNull(building)
    assert.isNull(active!.problem)
  })

  test('a run for a model that is not chosen any more never takes over', async ({
    client,
    assert,
  }) => {
    const user = await createCandidate(PAYMENTS)
    const { admin, connection, space, server } = await useVectors(client)
    const other = await embeddingServer()
    await connectEmbeddings(other, 'embed-next')
    await send(client, admin, 'post', '/admin/llm/vectors')
    await LlmAssignment.query()
      .where('purpose', 'embedding')
      .update({ connection_id: connection.id })
    await drainJobs()
    assert.lengthOf(other.seen, 0)
    await tendVectors()
    const spaces = await MeaningSpace.all()
    assert.deepEqual(
      spaces.map(({ id, status }) => ({ id, status })),
      [{ id: space.id, status: 'active' }]
    )
    // The one in use goes on as before.
    const sent = server.texts().length
    await CandidateProfile.query().where('user_id', user.id).update({ headline: 'New' })
    await refreshTalentProfile(user.id)
    await drainJobs()
    assert.lengthOf(server.texts(), sent + 1)
  })

  test('a model that finds everything alike is not used', async ({ client, assert }) => {
    const user = await createCandidate(PAYMENTS)
    const server = await embeddingServer()
    server.answer = ({ input }) => ({ data: input.map(() => ({ embedding: [1, 1, 1] })) })
    await connectEmbeddings(server)
    const admin = await createUser({ role: 'admin' })
    await send(client, admin, 'post', '/admin/llm/vectors')
    await drainJobs()
    const { active, building } = await overview(client, admin)
    assert.isNull(active)
    assert.match(building!.problem!, /does not tell/)
    // Nobody's text was sent to it.
    assert.lengthOf(server.texts(), SAMPLE_TEXTS.length)
    assert.equal(await stateOf(profileRow(user.id)), 'waiting')
    // The scheduler does not try all day.
    assert.equal(await tendVectors(), 0)
    assert.equal(await tendVectors(DateTime.now().plus({ hours: 7 }).toJSDate()), 1)
  })

  test('a text that is too long is cut, and one that is refused is left out', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany()
    const long = await createAdvert(company, {
      ...FINTECH,
      description: `${FINTECH.description} ${'And more of it. '.repeat(300)}`,
    })
    const bad = await createAdvert(company, { title: 'Refused', description: 'Not this one.' })
    const good = await createAdvert(company, WAREHOUSE)
    const server = await embeddingServer()
    server.answer = (request) =>
      request.input.some((text) => text.length > 1000 || text.startsWith('Refused'))
        ? { status: 400, error: { message: 'input too long' } }
        : server.vectors(request)
    await connectEmbeddings(server)
    const admin = await createUser({ role: 'admin' })
    await send(client, admin, 'post', '/admin/llm/vectors')
    await drainJobs()
    assert.equal(await stateOf(advertRow(long.id)), 'ready')
    assert.equal(await stateOf(advertRow(bad.id)), 'refused')
    assert.equal(await stateOf(advertRow(good.id)), 'ready')
    const { active } = await overview(client, admin)
    assert.equal(active!.counts.refused, 1)
  })

  test('a long run lets others have the model in between', async ({ client, assert, cleanup }) => {
    const { company } = await createCompany()
    for (let index = 0; index < 40; index++) await createJob(company, FINTECH)
    const server = await embeddingServer()
    const now = Date.now
    cleanup(() => {
      Date.now = now
    })
    let slow = 0
    server.answer = (request) => {
      slow += 40_000
      Date.now = () => now() + slow
      return server.vectors(request)
    }
    await connectEmbeddings(server)
    const admin = await createUser({ role: 'admin' })
    await send(client, admin, 'post', '/admin/llm/vectors')
    const ends = []
    for (const at of [0, 1, 2]) {
      const results = await drainJobs(DateTime.now().plus({ minutes: at }))
      ends.push(...results.filter(({ kind }) => kind === 'vectors').map(({ result }) => result))
    }
    assert.deepEqual(ends, ['next_turn', 'next_turn', 'activated'])
    const { active } = await overview(client, admin)
    assert.equal(active!.counts.ready, 40)
    // Every text once.
    assert.lengthOf(server.texts(), SAMPLE_TEXTS.length + 40)
  })
})

test.group('Matching by meaning: jobs for a candidate', (group) => {
  needsPgvector(group)

  test('an advert in other words is there and says why, one of another kind is not', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany()
    const job = await createAdvert(company, FINTECH, ['Kafka'])
    await createAdvert(company, WAREHOUSE, ['Forklift'])
    const hidden = await createAdvert(company, FINTECH)
    const closed = await createAdvert(company, FINTECH)
    const applied = await createAdvert(company, FINTECH)
    // Nobody needs a skill for it.
    const user = await createCandidate(PAYMENTS)
    await createApplication(applied, user)
    await useVectors(client)
    // Their vectors are still there.
    await hidden.merge({ hiddenAt: DateTime.now() }).save()
    await closed.merge({ status: 'closed' }).save()

    const page = await forYou(client, user)
    assert.isFalse(page.hasSkills)
    assert.deepEqual(
      page.jobs.map(({ id, byMeaning }) => ({ id, byMeaning })),
      [{ id: job.id, byMeaning: true }]
    )
  })

  test('it orders the list, but changes no score', async ({ client, assert }) => {
    const { company } = await createCompany()
    const close = await createAdvert(company, FINTECH, ['Go', 'Kafka', 'Rust'])
    const far = await createAdvert(company, WAREHOUSE, ['Go', 'Kafka', 'Rust'])
    const user = await createCandidate(PAYMENTS, { skills: ['Go'], agreed: false })
    const scores = (page: ForYou) =>
      Object.fromEntries(page.jobs.map(({ id, match }) => [id, match]))
    const before = await forYou(client, user)
    assert.deepEqual(
      before.jobs.map(({ id }) => id),
      [far.id, close.id]
    )

    await useVectors(client)
    // Nothing changes for somebody who did not agree.
    const still = await forYou(client, user)
    assert.deepEqual(still.jobs, before.jobs)

    await send(client, user, 'put', '/profile/meaning', { agreed: true })
    await drainJobs()
    const after = await forYou(client, user)
    assert.deepEqual(
      after.jobs.map(({ id }) => id),
      [close.id, far.id]
    )
    assert.deepEqual(scores(after), scores(before))
    assert.isTrue(after.jobs.every((job) => job.byMeaning === undefined))
  })
})

test.group('Matching by meaning: people for a company', (group) => {
  needsPgvector(group)

  test('the pool is searched by meaning, words first', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await createJob(company)
    await createCandidate({ headline: 'Fintech lawyer', description: 'Contracts.' }, { pool: true })
    await createCandidate(PAYMENTS, { pool: true })
    await createCandidate(NURSE, { pool: true })
    await createCandidate(PAYMENTS, { pool: true, agreed: false })
    await createCandidate(PAYMENTS)
    const { server } = await useVectors(client)

    const page = await searchPool(client, owner, 'q=fintech')
    assert.equal(page.meaning, 'used')
    assert.equal(page.meta.total, 2)
    assert.deepEqual(
      page.candidates.map(({ headline, byMeaning }) => ({ headline, byMeaning })),
      [
        { headline: 'Fintech lawyer', byMeaning: undefined },
        { headline: PAYMENTS.headline, byMeaning: true },
      ]
    )

    // The same words again are not asked again; exact ones never.
    const sent = server.texts().length
    await searchPool(client, owner, 'q=fintech')
    const exact = await searchPool(client, owner, `q=${encodeURIComponent('"fintech"')}`)
    assert.equal(exact.meta.total, 1)
    assert.equal(exact.meaning, 'off')
    await searchPool(client, owner, 'q=mail%40example.com')
    await searchPool(client, owner, 'q=the')
    await searchPool(client, owner, '')
    assert.lengthOf(server.texts(), sent)
  })

  test('the other filters and the rules of the pool hold for meaning too', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany({ name: 'Secretfirm' })
    const job = await createAdvert(company, FINTECH, ['Kafka'])
    const other = await createCompany()
    const otherJob = await createAdvert(other.company, FINTECH, ['Kafka'])
    // Worked at Secretfirm, so is hidden from it.
    const user = await createCandidate(PAYMENTS, { pool: true, skills: ['Go'] })
    await useVectors(client)

    assert.equal(await countPool(client, owner, 'q=fintech'), 0)
    assert.lengthOf(await rowsOf(shortlist(client, owner, job)), 0)
    assert.equal(await countPool(client, other.owner, 'q=fintech'), 1)
    assert.equal(await countPool(client, other.owner, 'q=fintech&skills=Go'), 1)
    assert.equal(await countPool(client, other.owner, 'q=fintech&skills=Rust'), 0)
    assert.lengthOf(await rowsOf(shortlist(client, other.owner, otherJob)), 1)

    // Who leaves the pool is gone at once, whatever vectors there are.
    await switchOff(user)
    assert.equal(await stateOf(profileRow(user.id)), 'ready')
    assert.equal(await countPool(client, other.owner, 'q=fintech'), 0)
    assert.lengthOf(await rowsOf(shortlist(client, other.owner, otherJob)), 0)
  })

  test('the shortlist ends with those who are close, marked and without a new score', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createAdvert(company, FINTECH, ['Kafka', 'Go'])
    await createCandidate(PAYMENTS, { pool: true, skills: ['Figma'] })
    await createCandidate(NURSE, { pool: true, skills: ['Go'] })
    await createCandidate(NURSE, { pool: true, skills: ['Figma'] })
    await createApplication(job)
    const before = await shortlist(client, owner, job)
    assert.lengthOf(before.rows, 2)
    assert.equal(before.byMeaning, 0)
    await useVectors(client)

    const page = await shortlist(client, owner, job)
    assert.equal(page.byMeaning, 1)
    assert.deepEqual(page.counts, before.counts)
    assert.deepEqual(page.rows.slice(0, 2), before.rows)
    const last = page.rows[2] as Extract<ShortlistRow, { type: 'pool' }>
    assert.isTrue(last.byMeaning)
    assert.equal(last.candidate.headline, PAYMENTS.headline)
    assert.notInclude(JSON.stringify(page.rows), 'Secret')
    const applicants = await shortlist(client, owner, job, '?show=applicants')
    assert.lengthOf(applicants.rows, 1)
  })

  test('the match of an application is the same with and without vectors', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createAdvert(company, FINTECH, ['Kafka', 'Go'])
    const people = [
      await createCandidate(PAYMENTS, { skills: ['Go'] }),
      await createCandidate(NURSE, { skills: ['Go', 'Kafka'] }),
      await createCandidate(PAYMENTS),
    ]
    const applications: Application[] = []
    for (const user of people) {
      const application = await createApplication(job, user)
      application.profileSnapshot = makeSnapshot(await loadStructuredProfile(user.id))
      applications.push(await application.save())
    }
    await job.load('tags')
    const url = `/employer/jobs/${job.id}/applicants?sort=match`
    const seen = async () => {
      const page = await propsOf<{ applications: unknown[] }>(client, owner, url)
      const matches = applications.map((application) => matchApplication(job, application))
      return { matches, list: page.applications }
    }
    const before = await seen()
    await useVectors(client)
    assert.deepEqual(await seen(), before)
  })

  test('without an answer the search goes by words', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await createJob(company)
    await createCandidate({ headline: 'Fintech lawyer', description: 'Law.' }, { pool: true })
    await createCandidate(PAYMENTS, { pool: true })
    const { server } = await useVectors(client)
    server.answer = () => ({ status: 503, error: 'busy' })
    const sent = server.seen.length
    for (const query of ['q=fintech', 'q=billing']) {
      const page = await searchPool(client, owner, query)
      assert.equal(page.meaning, 'failed')
      assert.isTrue(page.searchesByMeaning)
    }
    // One try, and none for the next search.
    assert.lengthOf(server.seen, sent + 1)
  })

  test('nor is a company asked beyond its budget', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await createJob(company)
    await createCandidate(PAYMENTS, { pool: true })
    const { server, connection } = await useVectors(client)
    await connection.merge({ inputPrice: 1000, outputPrice: 1000 }).save()
    await setBudget(company.id, 0)
    const sent = server.seen.length
    const page = await searchPool(client, owner, 'q=fintech')
    assert.equal(page.meaning, 'failed')
    assert.lengthOf(server.seen, sent)
  })
})
