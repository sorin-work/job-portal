import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Assert } from '@japa/assert'
import type { ApiClient, ApiResponse } from '@japa/api-client'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import router from '@adonisjs/core/services/router'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import Application from '#models/application'
import ApplicationAnswer from '#models/application_answer'
import ApplicationNote from '#models/application_note'
import AuditLog from '#models/audit_log'
import Company from '#models/company'
import CompanyMember from '#models/company_member'
import type Job from '#models/job'
import ScreeningQuestion from '#models/screening_question'
import Tag from '#models/tag'
import type User from '#models/user'
import type { SharedPreferences } from '#domain/availability'
import type {
  ProfileEducation,
  ProfileExperience,
  ProfileLink,
  ProfileSkill,
} from '#domain/profile'
import { API_REQUESTS_PER_MINUTE, API_SCOPE_KEYS, type ApiScope } from '#domain/public_api'
import { deleteAccount } from '#services/account_deletion'
import { storageRoot } from '#services/cv_storage'
import { openApi } from '#services/public_api/openapi'
import { issueToken } from '#services/public_api/tokens'
import { addMember, createApplication, createCompany, createJob, createUser } from '#tests/helpers'

const API = '/api/v1'

const tokenFor = async (
  company: Company,
  owner: User,
  scopes: ApiScope[] = API_SCOPE_KEYS,
  expiresAt: Date | null = null
) => issueToken(company, owner, { name: 'HR system', scopes, expiresAt })

const get = (client: ApiClient, path: string, token?: string) => {
  const request = client.get(path.startsWith('/') ? path : `${API}/${path}`)
  return token ? request.header('authorization', `Bearer ${token}`) : request
}

const errorCode = (response: { body: () => any }) => response.body().error?.code

/** Required, so that a new field of the copy has to be added here. */
const skill: Required<ProfileSkill> = {
  id: 9001,
  tagId: 9002,
  slug: 'typescript-slug',
  name: 'TypeScript',
  level: 3,
  years: 5,
  source: 'cv',
  testPassed: '2026-11',
}
const experience: Required<ProfileExperience> = {
  id: 9003,
  title: 'Developer',
  company: 'Tidewater',
  location: 'Lisbon',
  startMonth: '2021-03',
  endMonth: null,
  description: 'Built things.',
  source: 'manual',
}
const education: Required<ProfileEducation> = {
  id: 9004,
  school: 'University of Porto',
  degree: 'BSc',
  field: 'Computing',
  startYear: 2014,
  endYear: 2018,
  source: 'manual',
}
const profileLink: Required<ProfileLink> = {
  id: 9005,
  url: 'https://github.com/casey-makes',
  confirmed: '2026-12',
}
const preferences: Required<SharedPreferences> = {
  availableFrom: '2027-03-01',
  hoursPerWeek: 32,
  minPay: { amount: 98_765, currency: 'EUR', period: 'year' },
  employmentTypes: ['full_time'],
  remotePolicies: ['remote'],
  timeZone: 'Europe/Lisbon',
  workPermits: [{ country: 'EU', needed: false }],
}

async function assertStatus(request: PromiseLike<ApiResponse>, status: number) {
  const response = await request
  response.assertStatus(status)
}

async function storedCv() {
  const key = `cvs/${randomUUID()}.pdf`
  await mkdir(join(storageRoot(), 'cvs'), { recursive: true })
  await writeFile(join(storageRoot(), key), '%PDF-1.4 a cv')
  return key
}

/** An application with everything a candidate can send, and more. */
async function fullApplication(job: Job, candidate?: User) {
  const application = await createApplication(job, candidate)
  const cvPath = await storedCv()
  await application
    .merge({
      fetchable: true,
      candidatePhone: '+351 555 0100',
      candidateHeadline: 'Backend developer',
      cvPath,
      cvName: 'Résumé "履歴書".pdf',
      preferences,
      profileSnapshot: {
        version: 1,
        skills: [skill],
        experiences: [experience],
        educations: [education],
        links: [profileLink],
      },
    })
    .save()
  const question = await ScreeningQuestion.create({
    jobId: job.id,
    position: 1,
    prompt: 'Can you travel?',
    kind: 'yes_no',
    required: true,
  })
  await ApplicationAnswer.create({
    applicationId: application.id,
    questionId: question.id,
    answer: 'yes',
  })
  return application
}

async function setup(scopes?: ApiScope[]) {
  const { company, owner } = await createCompany()
  const job = await createJob(company, { salaryMin: 60_000, salaryCurrency: 'EUR' })
  const [tag] = await Tag.findOrCreateMany(['TypeScript'])
  await job.related('tags').attach({ [tag.id]: { required: true, min_years: 3 } })
  const { token, row } = await tokenFor(company, owner, scopes)
  return { company, owner, job, token, row }
}

/* --------------------------------------------- what the answers look like */

/** As much of JSON Schema as the description uses. Anything else is an error. */
function matches(schema: any, value: unknown, at: string): string[] {
  const root = openApi() as any
  const { description, format, default: fallback, minimum, ...rules } = schema
  if (rules.$ref) {
    const name = rules.$ref.split('/').at(-1)
    return matches(root.components.schemas[name], value, at)
  }
  const { type, enum: allowed, properties, required, additionalProperties, items, ...rest } = rules
  if (Object.keys(rest).length) return [`${at}: cannot check ${Object.keys(rest)}`]
  if (allowed) return allowed.includes(value) ? [] : [`${at}: ${value} is not in the list`]

  const is =
    value === null
      ? 'null'
      : Array.isArray(value)
        ? 'array'
        : Number.isInteger(value)
          ? 'integer'
          : typeof value
  if (![type].flat().includes(is)) return [`${at}: is ${is}, should be ${type}`]
  if (format === 'date-time' && value !== null && !/^\d{4}-.*T.*\.\d{3}Z$/.test(String(value))) {
    return [`${at}: ${value} is no time`]
  }
  if (is === 'array') {
    return (value as unknown[]).flatMap((item, index) => matches(items, item, `${at}[${index}]`))
  }
  if (is !== 'object') return []
  if (additionalProperties !== false) return [`${at}: takes any field`]
  const record = value as Record<string, unknown>
  return [
    ...required
      .filter((name: string) => !(name in record))
      .map((name: string) => `${at}: no ${name}`),
    ...Object.entries(record).flatMap(([name, field]) =>
      properties[name]
        ? matches(properties[name], field, `${at}.${name}`)
        : [`${at}: ${name} is new`]
    ),
  ]
}

function assertDescribed(
  assert: Assert,
  path: string,
  response: { status(): number; body(): any },
  method: 'get' | 'post' = 'get'
) {
  const { paths, components } = openApi() as any
  let answer = paths[path][method].responses[response.status()]
  assert.exists(answer, `${path} does not describe ${response.status()}`)
  if (answer.$ref) answer = components.responses[answer.$ref.split('/').at(-1)]
  const { schema } = answer.content['application/json']
  assert.deepEqual(matches(schema, response.body(), path), [])
}

test.group('Public API: reading', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('the description has exactly the routes there are', ({ assert }) => {
    const routes = Object.values(router.toJSON())
      .flat()
      .filter((route) => route.pattern.startsWith('/api/'))
    // One address writes, and all the others only read.
    const writing = `${API}/projects/:id/pieces`
    for (const route of routes) {
      const methods = route.pattern === writing ? ['POST'] : ['GET', 'HEAD']
      assert.sameMembers(route.methods, methods, route.pattern)
    }
    const described = Object.entries(openApi().paths).flatMap(([path, operations]) =>
      Object.keys(operations).map(
        (method) => `${method.toUpperCase()} ${API}${path.replace(/\{(\w+)\}/g, ':$1')}`
      )
    )
    assert.sameMembers(
      routes.map(({ pattern, methods }) => `${methods[0]} ${pattern}`),
      // Reached through a link from an answer, never put together by hand.
      [...described, `GET ${API}/cv-files/:id`]
    )
  })

  test('the description is there for everybody, and names every scope', async ({
    client,
    assert,
  }) => {
    const response = await client.get(`${API}/openapi.json`)
    response.assertStatus(200)
    assert.equal(response.body().openapi, '3.1.0')
    const scopes = Object.values(response.body().paths).flatMap((path: any) =>
      Object.values(path).flatMap((operation: any) =>
        operation.security.flatMap((entry: any) => entry.token)
      )
    )
    assert.sameMembers([...new Set(scopes)], [...API_SCOPE_KEYS])
  })

  test('adverts, in a list and alone, as described', async ({ client, assert }) => {
    const { job, token } = await setup()
    const list = await get(client, 'jobs', token)
    list.assertStatus(200)
    assertDescribed(assert, '/jobs', list)
    assert.lengthOf(list.body().data, 1)

    await fullApplication(job)
    const one = await get(client, `jobs/${job.id}`, token)
    assertDescribed(assert, '/jobs/{id}', one)
    const { data } = one.body()
    assert.equal(data.state, 'published')
    assert.isTrue(data.listed)
    assert.deepEqual(data.salary, { min: 60_000, max: null, currency: 'EUR', per: 'year' })
    assert.deepEqual(data.skills, [{ name: 'TypeScript', required: true, min_years: 3 }])
    assert.deepEqual(data.questions, [
      { question: 'Can you travel?', kind: 'yes_no', required: true },
    ])
    assert.match(data.url, /^http.*\/jobs\/\d+-backend-developer$/)
  })

  test('applications, in a list and alone, as described', async ({ client, assert }) => {
    const { job, token } = await setup()
    const application = await fullApplication(job)
    const list = await get(client, 'applications', token)
    list.assertStatus(200)
    assertDescribed(assert, '/applications', list)
    assert.equal(list.body().data[0].candidate.email, application.candidateEmail)

    const one = await get(client, `applications/${application.id}`, token)
    assertDescribed(assert, '/applications/{id}', one)
    const { data } = one.body()
    assert.equal(data.personal_data, 'included')
    assert.deepEqual(data.answers, [{ question: 'Can you travel?', answer: 'yes' }])
    assert.deepEqual(data.profile, {
      skills: [{ name: 'TypeScript', level: 3, years: 5 }],
      experience: [
        {
          title: 'Developer',
          company: 'Tidewater',
          location: 'Lisbon',
          start_month: '2021-03',
          end_month: null,
          description: 'Built things.',
        },
      ],
      education: [
        {
          school: 'University of Porto',
          degree: 'BSc',
          field: 'Computing',
          start_year: 2014,
          end_year: 2018,
        },
      ],
      links: ['https://github.com/casey-makes'],
    })
    assert.deepEqual(data.availability, {
      available_from: '2027-03-01',
      hours_per_week: 32,
      employment_types: ['full_time'],
      workplaces: ['remote'],
      time_zone: 'Europe/Lisbon',
      work_permits: [{ country: 'EU', needed: false }],
    })
    assert.deepEqual(data.cv, { file_name: 'Résumé "履歴書".pdf' })
  })

  test('nothing goes out that is only for the people of the company', async ({
    client,
    assert,
  }) => {
    const { job, owner, token } = await setup()
    const application = await fullApplication(job)
    await ApplicationNote.create({
      applicationId: application.id,
      authorId: owner.id,
      body: 'SECRET-NOTE',
    })
    await job.merge({ hiddenAt: DateTime.now(), hiddenReason: 'SECRET-REASON' }).save()
    const answers = await Promise.all(
      ['jobs', `jobs/${job.id}`, 'applications', `applications/${application.id}`].map((path) =>
        get(client, path, token)
      )
    )
    const said = JSON.stringify(answers.map((answer) => answer.body()))
    // A shared minimum pay, a passed test, where things came from, file names of ours.
    for (const secret of ['SECRET', '98765', '2026-11', 'min_pay', 'minPay', 'source', 'cvs/']) {
      assert.notInclude(said, secret)
    }
    assert.notInclude(said, 'typescript-slug')
    assert.isFalse(answers[1].body().data.listed)
  })

  /**
   * The tables whose rows the API reads. True goes out, a text is why not. A
   * new column makes this fail: decide, and if it goes out, add it to the
   * presenter, to openapi.ts and to docs/public-api.md, and see whether the
   * privacy page and the note on the application form still say it all.
   */
  const DECIDED: Record<string, Record<string, true | string>> = {
    applications: {
      id: true,
      job_id: true,
      candidate_id: 'the account is none of their business',
      candidate_name: true,
      candidate_email: true,
      candidate_phone: true,
      candidate_headline: true,
      cover_letter: true,
      cv_path: 'our file name',
      cv_name: true,
      status: true,
      withdrawn_at: true,
      anonymised_at: true,
      created_at: true,
      updated_at: true,
      profile_snapshot: true,
      preferences: true,
      fetchable: true,
      source: 'the candidate is told that it is on the page here, not that it is fetched',
    },
    application_answers: {
      id: 'nothing to do with it',
      application_id: true,
      question_id: 'the words of the question are there',
      answer: true,
    },
    screening_questions: {
      id: 'nothing to do with it',
      job_id: true,
      position: true,
      prompt: true,
      kind: true,
      required: true,
      created_at: 'nobody asks',
    },
    jobs: {
      id: true,
      company_id: 'it is their own',
      created_by_id: 'a person of the team',
      title: true,
      slug: true,
      description: true,
      description_html: 'made from the description',
      location: true,
      remote_policy: true,
      employment_type: true,
      seniority: true,
      salary_min: true,
      salary_max: true,
      salary_currency: true,
      salary_period: true,
      tags_text: 'for our search',
      search_vector: 'for our search',
      status: true,
      advert_days: 'the end is there',
      asks_identity: 'identity checks stay here',
      client: true,
      published_at: true,
      first_published_at: 'for the numbers about hiring',
      expires_at: true,
      closed_at: true,
      reminder_sent_at: 'our own business',
      hidden_at: true,
      hidden_reason: 'from a moderator to the owners',
      hidden_by_id: 'a moderator',
      created_at: true,
      updated_at: true,
    },
  }

  test('every column is decided about', async ({ assert }) => {
    for (const [table, decided] of Object.entries(DECIDED)) {
      const { rows } = await db.rawQuery(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name = ?`,
        [table]
      )
      assert.sameMembers(
        rows.map((row: { column_name: string }) => row.column_name),
        Object.keys(decided),
        `${table}: may the new column leave the site? See DECIDED in public_api.spec.ts`
      )
    }
  })

  test('pages follow a cursor and miss nothing that arrives in between', async ({
    client,
    assert,
  }) => {
    const { job, token } = await setup()
    const ids: number[] = []
    for (let i = 0; i < 5; i++) {
      const { id } = await createApplication(job)
      ids.unshift(id)
    }

    const first = await get(client, 'applications?limit=2', token)
    const seen = first.body().data.map((row: any) => row.id)
    await createApplication(job)
    let next = first.body().next_cursor
    while (next) {
      const page = await get(client, `applications?limit=2&cursor=${next}`, token)
      seen.push(...page.body().data.map((row: any) => row.id))
      next = page.body().next_cursor
    }
    assert.deepEqual(seen, ids)

    const all = await get(client, 'applications?limit=6', token)
    assert.isNull(all.body().next_cursor)
  })

  test('filters', async ({ client, assert }) => {
    const { company, job, token } = await setup()
    const other = await createJob(company, { status: 'draft' })
    const old = await createApplication(job, undefined, 'offer')
    const recent = await createApplication(other)
    await db
      .from('applications')
      .where('id', old.id)
      .update({ created_at: '2026-01-01T00:00:00Z', updated_at: '2026-02-01T10:00:00Z' })

    const idsOf = async (path: string) => {
      const response = await get(client, path, token)
      response.assertStatus(200)
      return response.body().data.map((row: any) => row.id)
    }
    assert.deepEqual(await idsOf(`applications?job_id=${job.id}`), [old.id])
    assert.deepEqual(await idsOf('applications?stage=offer'), [old.id])
    assert.deepEqual(await idsOf('applications?stage=withdrawn'), [])
    const both = [recent.id, old.id]
    assert.deepEqual(await idsOf('applications?updated_since=2026-02-01T10:00:00Z'), both)
    assert.deepEqual(await idsOf('applications?updated_since=2026-02-01T11:00:00%2B01:00'), both)
    assert.deepEqual(await idsOf('applications?updated_since=2026-02-01T10:00:01Z'), [recent.id])
    assert.deepEqual(await idsOf('jobs?state=draft'), [other.id])
  })

  test('{$self} is refused and not guessed at')
    .with([
      'applications?limit=0',
      'applications?limit=101',
      'applications?limit=ten',
      'applications?cursor=17',
      'applications?cursor[]=c1',
      'applications?stage=gone',
      'applications?stag=new',
      'applications?job_id=99999999999',
      'applications?updated_since=yesterday',
      'applications?updated_since=2026-02-01',
      'applications?updated_since=2026-02-01T11:00:00+01:00',
      'jobs?state=open',
      'jobs?stage=new',
      'jobs/1?expand=all',
    ])
    .run(async ({ client, assert }, path) => {
      const { token } = await setup()
      const response = await get(client, path, token)
      response.assertStatus(400)
      assert.equal(errorCode(response), 'invalid_request')
      assert.equal(response.body().error.parameter, /\?(\w+)/.exec(path)![1])
      assertDescribed(assert, path.startsWith('jobs') ? '/jobs' : '/applications', response)
    })

  test('another company finds nothing', async ({ client, assert }) => {
    const { job } = await setup()
    const application = await fullApplication(job)
    const { token } = await setup()
    for (const path of [
      `jobs/${job.id}`,
      `applications/${application.id}`,
      `applications/${application.id}/cv`,
      'jobs/0',
      'jobs/nonsense',
      'applications/99999999999',
      'companies',
    ]) {
      const response = await get(client, path, token)
      response.assertStatus(404)
      assert.equal(errorCode(response), 'not_found', path)
    }
    const list = await get(client, `applications?job_id=${job.id}`, token)
    assert.deepEqual(list.body().data, [])
  })

  test('an application from before the form said so has no person in it', async ({
    client,
    assert,
  }) => {
    const { job, token } = await setup()
    const application = await fullApplication(job)
    await application.merge({ fetchable: false }).save()
    const one = await get(client, `applications/${application.id}`, token)
    assertDescribed(assert, '/applications/{id}', one)
    const { data } = one.body()
    assert.equal(data.personal_data, 'on_site_only')
    assert.equal(data.stage, 'new')
    assert.isNull(data.erased_at)
    for (const field of ['candidate', 'cover_letter', 'profile', 'availability', 'cv']) {
      assert.isNull(data[field], field)
    }
    assert.deepEqual(data.answers, [])
    const cv = await get(client, `applications/${application.id}/cv`, token)
    cv.assertStatus(404)
  })

  test('after the account is deleted it is shown as gone', async ({ client, assert }) => {
    mail.fake()
    const { job, token } = await setup()
    const candidate = await createUser({ fullName: 'Quinn Quill' })
    const application = await fullApplication(job, candidate)
    const link = await get(client, `applications/${application.id}/cv`, token)
    const before = new Date(Date.now() - 1000).toISOString()
    await deleteAccount(candidate)

    const one = await get(client, `applications/${application.id}`, token)
    assertDescribed(assert, '/applications/{id}', one)
    assert.equal(one.body().data.personal_data, 'erased')
    assert.isNotNull(one.body().data.erased_at)
    assert.isNull(one.body().data.candidate)
    assert.notInclude(JSON.stringify(one.body()), 'Deleted candidate')
    // Somebody who only looks now and then finds it as well.
    const list = await get(client, `applications?updated_since=${before}`, token)
    assert.include(
      list.body().data.map((row: any) => row.id),
      application.id
    )

    const cv = await get(client, `applications/${application.id}/cv`, token)
    cv.assertStatus(410)
    assertDescribed(assert, '/applications/{id}/cv', cv)
    const { url } = link.body().data
    const file = await get(client, new URL(url).pathname + new URL(url).search)
    file.assertStatus(410)
    mail.restore()
  })
})

test.group('Public API: CVs', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const linkOf = async (client: ApiClient, id: number, token: string) => {
    const response = await get(client, `applications/${id}/cv`, token)
    response.assertStatus(200)
    const url = new URL(response.body().data.url)
    return { response, path: url.pathname + url.search }
  }

  test('a link opens the file without a token', async ({ client, assert }) => {
    const { job, token } = await setup()
    const application = await fullApplication(job)
    const { response, path } = await linkOf(client, application.id, token)
    assertDescribed(assert, '/applications/{id}/cv', response)
    assert.notInclude(path, 'jobportal_')
    const minutes = DateTime.fromISO(response.body().data.expires_at).diffNow('minutes').minutes
    assert.approximately(minutes, 5, 0.5)

    const file = await get(client, path)
    file.assertStatus(200)
    file.assertHeader('content-type', 'application/pdf')
    file.assertHeader('cache-control', 'private, no-store')
    assert.include(file.header('content-disposition'), 'attachment; filename="R_sum_ _')
    assert.include(file.header('content-disposition'), "UTF-8''R%C3%A9sum%C3%A9")
  })

  test('a link is for one file, and ends with its token', async ({ client }) => {
    const { job, token, row } = await setup()
    const application = await fullApplication(job)
    const { company: stranger } = await createCompany()
    const other = await fullApplication(await createJob(stranger))
    const { path } = await linkOf(client, application.id, token)
    for (const changed of [
      path.replace(`/${application.id}?`, `/${other.id}?`),
      path.replace(`by=${row.id}`, `by=${row.id + 1}`),
      path.split('?')[0],
      path.replace(/signature=.{5}/, 'signature=aaaaa'),
    ]) {
      const response = await get(client, changed)
      response.assertStatus(404)
    }
    await row.merge({ revokedAt: DateTime.now() }).save()
    const late = await get(client, path)
    late.assertStatus(401)
  })

  test('an application without one, or whose file is lost', async ({ client }) => {
    const { job, token } = await setup()
    const application = await fullApplication(job)
    await application.merge({ cvPath: `cvs/${randomUUID()}.pdf` }).save()
    await assertStatus(get(client, `applications/${application.id}/cv`, token), 404)
    await application.merge({ cvPath: null }).save()
    await assertStatus(get(client, `applications/${application.id}/cv`, token), 404)
    const one = await get(client, `applications/${application.id}`, token)
    one.assertBodyContains({ data: { cv: null } })
  })
})

test.group('Public API: who gets in', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('without a token, with a wrong one and with half of one', async ({ client, assert }) => {
    const { token } = await setup()
    const none = await get(client, 'jobs')
    none.assertStatus(401)
    none.assertHeader('www-authenticate', 'Bearer')
    assert.equal(errorCode(none), 'missing_token')
    assertDescribed(assert, '/jobs', none)
    const wrong = [
      'abc',
      token.slice(0, -1),
      // The right handle with another secret.
      token.slice(0, 22) + 'x'.repeat(40),
      `jobportal_${'x'.repeat(52)}`,
    ]
    for (const given of wrong) {
      const response = await get(client, 'jobs', given)
      response.assertStatus(401)
      assert.equal(errorCode(response), 'invalid_token')
    }
    const basic = await client.get(`${API}/jobs`).header('authorization', `Basic ${token}`)
    basic.assertStatus(401)
  })

  test('scopes', async ({ client, assert }) => {
    const { job, token } = await setup(['jobs:read'])
    const application = await fullApplication(job)
    await assertStatus(get(client, 'jobs', token), 200)
    for (const path of ['applications', `applications/${application.id}`]) {
      const response = await get(client, path, token)
      response.assertStatus(403)
      assert.equal(errorCode(response), 'insufficient_scope')
      assertDescribed(assert, '/applications', response)
    }
    const { token: reader } = await setup(['applications:read'])
    await assertStatus(get(client, `applications/${application.id}/cv`, reader), 403)
    await assertStatus(get(client, 'jobs', reader), 403)
  })

  test('a token in the address is refused, also a good one', async ({ client, assert }) => {
    const { token } = await setup()
    for (const query of [`token=${token}`, `access_token=${token}`, `cursor=${token}`]) {
      const response = await get(client, `jobs?${query}`, token)
      response.assertStatus(400)
      assert.equal(errorCode(response), 'token_in_url')
      assert.notInclude(JSON.stringify(response.body()), token)
    }
  })

  test('revoked, expired, and a suspended company', async ({ client, assert }) => {
    const { company, owner, token, row } = await setup()
    await company.merge({ suspendedAt: DateTime.now() }).save()
    const suspended = await get(client, 'jobs', token)
    suspended.assertStatus(403)
    assert.equal(errorCode(suspended), 'company_suspended')
    await company.merge({ suspendedAt: null }).save()
    await assertStatus(get(client, 'jobs', token), 200)

    await row.merge({ revokedAt: DateTime.now() }).save()
    assert.equal(errorCode(await get(client, 'jobs', token)), 'token_revoked')

    const { token: ended } = await tokenFor(company, owner, undefined, new Date(Date.now() - 1000))
    assert.equal(errorCode(await get(client, 'jobs', ended)), 'token_expired')
  })

  test('a token ends when its maker is no owner any more', async ({ client, assert }) => {
    const { company, token } = await setup()
    const second = await addMember(company, 'owner')
    const { token: theirs } = await tokenFor(company, second)
    await assertStatus(get(client, 'jobs', theirs), 200)

    const seat = await CompanyMember.findByOrFail('userId', second.id)
    await seat.merge({ role: 'recruiter' }).save()
    assert.equal(errorCode(await get(client, 'jobs', theirs)), 'token_maker_left')
    await seat.merge({ role: 'owner' }).save()
    await assertStatus(get(client, 'jobs', theirs), 200)
    await seat.delete()
    assert.equal(errorCode(await get(client, 'jobs', theirs)), 'token_maker_left')
    await deleteAccount(second)
    assert.equal(errorCode(await get(client, 'jobs', theirs)), 'token_maker_left')
    // The one of the owner who stayed goes on.
    await assertStatus(get(client, 'jobs', token), 200)
  })

  test('for our own company, whose owners are the admins', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    const house = await Company.create({ name: 'The Board', slug: 'the-board', isHouse: true })
    const job = await createJob(house)
    const { token } = await tokenFor(house, admin)
    const response = await get(client, 'jobs', token)
    response.assertStatus(200)
    assert.equal(response.body().data[0].id, job.id)
    await admin.merge({ role: 'candidate' }).save()
    assert.equal(errorCode(await get(client, 'jobs', token)), 'token_maker_left')
  })

  test('a limit per token, with the headers for it', async ({ client, assert }) => {
    const { company, owner, token } = await setup()
    const first = await get(client, 'jobs', token)
    first.assertHeader('x-ratelimit-limit', String(API_REQUESTS_PER_MINUTE))
    first.assertHeader('x-ratelimit-remaining', String(API_REQUESTS_PER_MINUTE - 1))
    assert.match(first.header('x-ratelimit-reset')!, /^\d+$/)
    const rest = Array.from({ length: API_REQUESTS_PER_MINUTE - 1 })
    await Promise.all(rest.map(() => get(client, 'jobs/0', token)))
    const over = await get(client, 'jobs', token)
    over.assertStatus(429)
    assert.equal(errorCode(over), 'rate_limited')
    assert.isAtLeast(Number(over.header('retry-after')), 1)
    over.assertHeader('x-ratelimit-remaining', '0')
    assertDescribed(assert, '/jobs', over)
    const { token: other } = await tokenFor(company, owner)
    await assertStatus(get(client, 'jobs', other), 200)
  }).timeout(20_000)

  test('no session gets in, no cookie comes out, and a token opens no page', async ({
    client,
    assert,
  }) => {
    const { owner, token } = await setup()
    const signedIn = await client.get(`${API}/jobs`).loginAs(owner)
    signedIn.assertStatus(401)
    for (const response of [signedIn, await get(client, 'jobs', token)]) {
      assert.deepEqual(response.cookies(), {})
      assert.isUndefined(response.header('set-cookie'))
      response.assertHeader('cache-control', 'private, no-store')
      response.assertHeader('x-content-type-options', 'nosniff')
    }
    // What Inertia would answer with a redirect of its own.
    const inertia = await get(client, 'jobs', token).header('x-inertia', 'true')
    inertia.assertStatus(200)

    const page = await get(client, '/employer/company', token).redirects(0)
    page.assertStatus(302)
    page.assertHeader('location', '/login?next=%2Femployer%2Fcompany')
  })

  test('other sites get nothing, and nothing can be written', async ({ client, assert }) => {
    const { token } = await setup()
    const foreign = await get(client, 'jobs', token).header('origin', 'https://other.example')
    assert.isUndefined(foreign.header('access-control-allow-origin'))
    const preflight = await client
      .options(`${API}/jobs`)
      .header('origin', 'https://other.example')
      .header('access-control-request-method', 'GET')
      .header('access-control-request-headers', 'authorization')
    assert.isUndefined(preflight.header('access-control-allow-origin'))

    for (const method of ['post', 'put', 'patch', 'delete'] as const) {
      const response = await client[method](`${API}/jobs`).header(
        'authorization',
        `Bearer ${token}`
      )
      response.assertStatus(405)
      assert.equal(errorCode(response), 'read_only')
      assert.deepEqual(response.cookies(), {})
    }
  })

  test('the use of a token is noted', async ({ client, assert }) => {
    const { token, row } = await setup()
    assert.isNull(row.lastUsedAt ?? null)
    await get(client, 'jobs', token)
    await row.refresh()
    assert.isAbove(row.lastUsedAt!.toMillis(), Date.now() - 5000)
  })
})

test.group('Public API: the page of the owners', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a token is shown once and stored as a hash', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const response = await client
      .post('/employer/api/tokens')
      .loginAs(owner)
      .withCsrfToken()
      .accept('json')
      .json({ name: 'HR system', scopes: ['jobs:read'], endsOn: '2099-01-31' })
    response.assertStatus(200)
    response.assertHeader('cache-control', 'no-store')
    const { token } = response.body()
    assert.match(token, /^jobportal_[A-Za-z0-9]{52}$/)
    await assertStatus(get(client, 'jobs', token), 200)

    const row = await db.from('api_tokens').where('company_id', company.id).firstOrFail()
    assert.notInclude(JSON.stringify(row), token.slice(22))
    assert.equal(row.expires_at.toISOString(), '2099-02-01T00:00:00.000Z')
    const log = await AuditLog.findByOrFail('action', 'company.api_token_create')
    assert.notInclude(JSON.stringify(log.meta), token.slice(22))

    const page = await client.get('/employer/api').loginAs(owner).withInertia()
    page.assertInertiaComponent('employer/integrations/index')
    const [shown] = (page.inertiaProps as any).tokens
    assert.equal(shown.start, token.slice(0, 22))
    assert.equal(shown.state, 'active')
    assert.notInclude(JSON.stringify(page.inertiaProps), token.slice(22))
    assert.notInclude(JSON.stringify(page.inertiaProps), row.token_hash)
  })

  test('owners make and revoke them, nobody else', async ({ client, assert }) => {
    const { company, owner, token, row } = await setup()
    const member = await addMember(company)
    const { owner: stranger } = await createCompany()
    const data = { name: 'x', scopes: ['jobs:read'] }

    const make = (user: User) =>
      client.post('/employer/api/tokens').loginAs(user).withCsrfToken().accept('json').json(data)
    await assertStatus(make(member), 403)
    await assertStatus(client.get('/employer/api').loginAs(member), 403)
    const unverified = await createUser({ role: 'employer', verified: false })
    await CompanyMember.create({ companyId: company.id, userId: unverified.id, role: 'owner' })
    await assertStatus(make(unverified), 403)

    const revoke = (user: User) =>
      client.delete(`/employer/api/tokens/${row.id}`).loginAs(user).withCsrfToken().redirects(0)
    await assertStatus(revoke(member), 403)
    await assertStatus(revoke(stranger), 404)
    await assertStatus(get(client, 'jobs', token), 200)

    await company.merge({ suspendedAt: DateTime.now() }).save()
    await assertStatus(make(owner), 403)
    await assertStatus(revoke(owner), 302)
    await assertStatus(revoke(owner), 302)
    assert.equal(errorCode(await get(client, 'jobs', token)), 'token_revoked')
    const logged = await AuditLog.query().where('action', 'company.api_token_revoke')
    assert.lengthOf(logged, 1)
  })

  test('what cannot be is refused with a reason', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const make = (data: object) =>
      client.post('/employer/api/tokens').loginAs(owner).withCsrfToken().accept('json').json(data)
    for (const data of [
      { name: '', scopes: ['jobs:read'] },
      { name: 'x', scopes: [] },
      { name: 'x', scopes: ['jobs:write'] },
      { name: 'x', scopes: ['jobs:read'], endsOn: '2020-01-01' },
      { name: 'x', scopes: ['jobs:read'], endsOn: '2099-02-31' },
    ]) {
      const response = await make(data)
      response.assertStatus(422)
      assert.isString(response.body().errors[0].message)
    }
    for (let i = 0; i < 20; i++) await tokenFor(company, owner)
    const tooMany = await make({ name: 'x', scopes: ['jobs:read'] })
    tooMany.assertStatus(422)
    assert.include(tooMany.body().message, '20 tokens')
  })
})

test.group('Public API: what the forms say', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('an application from the form can be fetched, a row from anywhere else not', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const { job } = await setup()
    const candidate = await createUser()
    await client
      .post(`/jobs/${job.id}/apply`)
      .loginAs(candidate)
      .withCsrfToken()
      .file('cv', 'tests/fixtures/cv.pdf')
      .redirects(0)
    const sent = await Application.findByOrFail('candidateId', candidate.id)
    assert.isTrue(sent.fetchable)
    const other = await createApplication(job)
    await other.refresh()
    assert.isFalse(other.fetchable)
    mail.restore()
  })
})
