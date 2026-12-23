import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import testUtils from '@adonisjs/core/services/test_utils'
import ace from '@adonisjs/core/services/ace'
import db from '@adonisjs/lucid/services/db'
import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import CandidateLink from '#models/candidate_link'
import CandidatePreference from '#models/candidate_preference'
import CandidateProfile from '#models/candidate_profile'
import IdentityVerification from '#models/identity_verification'
import ProfileShare from '#models/profile_share'
import SkillTestAttempt from '#models/skill_test_attempt'
import User from '#models/user'
import { calendarDate } from '#domain/availability'
import { SHARE_LIMITS, SHARE_PARTS, dayAfter, type SharedProfile } from '#domain/shared_profile'
import { deleteAccount } from '#services/account_deletion'
import MockIdentity from '#services/identity/mock'
import { swapIdentityProvider } from '#services/identity/registry'
import { addEducation, addExperience, addSkill } from '#services/profile_service'
import { createShare, shareUrl, tidyShares } from '#services/profile_sharing'
import { createTest } from '#services/skill_bank_service'
import { setShown } from '#services/skill_test_service'
import {
  createApplication,
  createCompany,
  createJob,
  createUser,
  removeCommitted,
} from '#tests/helpers'

const BROWSER = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36'
const NOWHERE = `/shared/${'x'.repeat(32)}`
const today = calendarDate()
const PARTS = Object.keys(SHARE_PARTS)

const fields = (overrides: Record<string, unknown> = {}) => ({
  name: 'For the agency',
  shownName: 'first',
  parts: ['headline', 'skills'],
  endsOn: dayAfter(today, 30),
  ...overrides,
})

const make = (client: ApiClient, user: User, overrides?: Record<string, unknown>) =>
  client
    .post('/profile/shared')
    .loginAs(user)
    .withCsrfToken()
    .json(fields(overrides))
    .header('accept', 'text/html')
    .redirects(0)

const change = (client: ApiClient, user: User, id: number, overrides?: Record<string, unknown>) =>
  client
    .put(`/profile/shared/${id}`)
    .loginAs(user)
    .withCsrfToken()
    .json(fields(overrides))
    .header('accept', 'text/html')
    .redirects(0)

const endIt = (client: ApiClient, user: User, id: number) =>
  client.post(`/profile/shared/${id}/end`).loginAs(user).withCsrfToken().redirects(0)

const pathOf = (share: ProfileShare) => new URL(shareUrl(share)!).pathname

async function newShare(client: ApiClient, user: User, overrides?: Record<string, unknown>) {
  const response = await make(client, user, overrides)
  response.assertStatus(302)
  response.assertHeader('location', '/profile/shared')
  return ProfileShare.query().where('user_id', user.id).orderBy('id', 'desc').firstOrFail()
}

/** As somebody with a browser and without an account. */
const open = (client: ApiClient, path: string) => client.get(path).header('user-agent', BROWSER)

async function pageAt(client: ApiClient, path: string) {
  const response = await open(client, path).withInertia()
  return response.inertiaProps.page as SharedProfile | null
}

async function visits(share: ProfileShare) {
  await share.refresh()
  return share.visits
}

/** Somebody with everything there is, and marks on all that must stay inside. */
async function fullProfile() {
  const user = await createUser({
    fullName: 'Ana Pop',
    email: `inside-1-${Date.now()}@example.com`,
  })
  await CandidateProfile.create({
    userId: user.id,
    headline: 'Baker, reach me at inside-2@example.com',
    location: 'inside-3',
    phone: '+40 721 555 019',
    summary: 'inside-4',
    cvName: 'inside-5.pdf',
    cvPath: 'inside-6.pdf',
    cvSize: 1,
  })
  await addSkill(user.id, { name: 'Pastry', level: 3, years: 5 })
  await addExperience(user.id, {
    title: 'Baker',
    company: 'Good Bread',
    startMonth: '2020-01',
    description: 'Night shifts. Call +40 721 555 019 or see www.inside-7.example.',
  })
  await addEducation(user.id, { school: 'Baking School', endYear: 2019 })
  await CandidatePreference.create({
    userId: user.id,
    openToWork: true,
    availableFrom: null,
    hoursPerWeek: 32,
    minPay: 98765,
    minPayCurrency: 'EUR',
    minPayPeriod: 'year',
    shareMinPay: true,
    employmentTypes: ['part_time'],
    remotePolicies: [],
    timeZone: 'Europe/Bucharest',
    workPermits: [{ country: 'RO', needed: false }],
  })
  await CandidateLink.createMany([
    {
      userId: user.id,
      url: 'https://github.com/anapop',
      githubId: Date.now(),
      confirmedAt: DateTime.fromISO('2026-10-10T12:00:00Z'),
    },
    { userId: user.id, url: 'https://inside-8.example' },
  ])
  await IdentityVerification.create({
    userId: user.id,
    provider: 'mock',
    reference: randomUUID(),
    providerSessionId: randomUUID(),
    status: 'verified',
    nameMatch: 'matches',
    verifiedAt: DateTime.fromISO('2026-05-17T12:00:00Z'),
  })
  const attempt = await passedTest(user, 'Pastry', '2026-11-05T12:00:00Z')
  const { company } = await createCompany({ name: 'inside-9' })
  const application = await createApplication(await createJob(company), user)
  await application.merge({ coverLetter: 'inside-10' }).save()
  return { user, attempt }
}

async function passedTest(user: User, name: string, on: string) {
  const bank = await createTest({
    name,
    enabled: true,
    questionCount: 5,
    minutes: 10,
    passPercent: 60,
  })
  const finishedAt = DateTime.fromISO(on)
  return SkillTestAttempt.create({
    userId: user.id,
    skillTestId: bank.id,
    status: 'passed',
    startedAt: finishedAt,
    endsAt: finishedAt.plus({ minutes: 10 }),
    finishedAt,
    questionIds: [1, 2, 3, 4, 5],
    needed: 3,
    correct: 4,
    validUntil: DateTime.now().plus({ days: 100 }),
    shownAt: finishedAt,
  })
}

const EMPTY = {
  name: null,
  headline: null,
  line: null,
  skills: [],
  experiences: [],
  educations: [],
  availability: [],
  checked: { tests: [], identity: null, links: [] },
}

test.group('The page behind a link', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => swapIdentityProvider(new MockIdentity({ secret: 'test' })))

  test('with everything on it shows this, and nothing that has to stay inside', async ({
    client,
    assert,
  }) => {
    const { user } = await fullProfile()
    const share = await newShare(client, user, {
      name: 'inside-11',
      shownName: 'full',
      parts: PARTS,
      line: 'Write to ana@bakers.example',
    })
    const response = await open(client, pathOf(share)).withInertia()
    response.assertStatus(200)
    assert.deepEqual(response.inertiaProps.page, {
      name: 'Ana Pop',
      headline: 'Baker, reach me at [removed]',
      line: 'Write to ana@bakers.example',
      skills: [{ name: 'Pastry', level: 3, years: 5 }],
      experiences: [
        {
          title: 'Baker',
          company: 'Good Bread',
          location: null,
          startMonth: '2020-01',
          endMonth: null,
          description: 'Night shifts. Call [removed] or see [removed]',
        },
      ],
      educations: [
        { school: 'Baking School', degree: null, field: null, startYear: null, endYear: 2019 },
      ],
      availability: [
        { label: 'Hours per week', value: '32' },
        { label: 'Employment', value: 'Part time' },
        { label: 'Time zone', value: 'Europe/Bucharest' },
      ],
      checked: {
        tests: [{ name: 'Pastry', month: '2026-11' }],
        identity: { month: '2026-05', nameShown: true },
        links: [{ url: 'https://github.com/anapop', confirmed: '2026-10' }],
      },
      endsOn: dayAfter(today, 30),
    })

    const page = await open(client, pathOf(share))
    const html = page.text()
    assert.include(html, 'Good Bread')
    assert.notMatch(html, /inside-|98765|98,765|555 ?019|Romania/)
    assert.notInclude(html, String(user.email))
  })

  test('with everything off there is nothing about the person in the props', async ({
    client,
    assert,
  }) => {
    const { user } = await fullProfile()
    const share = await newShare(client, user, { shownName: 'none', parts: [] })
    const response = await open(client, pathOf(share)).withInertia()
    response.assertStatus(200)
    // All of them, so that a prop added for every page is noticed here.
    assert.deepEqual(response.inertiaProps, {
      page: { ...EMPTY, endsOn: dayAfter(today, 30) },
      user: null,
      openReports: 0,
      unread: 0,
      companyNotice: null,
      workingFor: null,
      rights: [],
      flash: { success: null, error: null },
      errors: {},
    })
    const page = await open(client, pathOf(share))
    assert.notMatch(page.text(), /Ana|Pop|inside-|Pastry/)
  })

  test('everybody gets the same page, signed in or not', async ({ client, assert }) => {
    const { user } = await fullProfile()
    const { owner } = await createCompany()
    const admin = await createUser({ role: 'admin' })
    const share = await newShare(client, user, { parts: PARTS })
    const stranger = await open(client, pathOf(share)).withInertia()
    for (const visitor of [user, owner, admin, await createUser()]) {
      const page = await open(client, pathOf(share)).loginAs(visitor).withInertia()
      assert.deepEqual(page.inertiaProps, stranger.inertiaProps)
    }
  })

  test('the form shows a preview from the same facts', async ({ client, assert }) => {
    const { user } = await fullProfile()
    const form = await client.get('/profile/shared/new').loginAs(user).withInertia()
    form.assertStatus(200)
    assert.sameMembers(Object.keys(form.inertiaProps.facts), [
      'fullName',
      'headline',
      'skills',
      'experiences',
      'educations',
      'availability',
      'tests',
      'identity',
      'links',
    ])
    assert.notMatch(JSON.stringify(form.inertiaProps.facts), /inside-|98765|555 ?019/)
  })

  test('a change of the choice or of the profile is there at once', async ({ client, assert }) => {
    const { user } = await fullProfile()
    const share = await newShare(client, user, { shownName: 'full', parts: ['skills', 'headline'] })
    const path = pathOf(share)
    const before = await pageAt(client, path)
    assert.equal(before!.name, 'Ana Pop')

    const changed = await change(client, user, share.id, { shownName: 'none', parts: ['headline'] })
    changed.assertHeader('location', '/profile/shared')
    await CandidateProfile.query().where('user_id', user.id).update({ headline: 'Miller' })
    const after = await pageAt(client, path)
    assert.isNull(after!.name)
    assert.deepEqual(after!.skills, [])
    assert.equal(after!.headline, 'Miller')
  })

  test('a test that is not shown, or not valid any more, is not there', async ({
    client,
    assert,
  }) => {
    const { user, attempt } = await fullProfile()
    const share = await newShare(client, user, { parts: ['tests'] })
    const none = { ...EMPTY, name: 'Ana', endsOn: share.endsOn.toISODate() }
    const before = await pageAt(client, pathOf(share))
    assert.lengthOf(before!.checked.tests, 1)

    await setShown(user.id, attempt.skillTestId, false)
    assert.deepEqual(await pageAt(client, pathOf(share)), none as unknown as SharedProfile)

    await setShown(user.id, attempt.skillTestId, true)
    await attempt.refresh()
    await attempt.merge({ validUntil: DateTime.now().minus({ days: 1 }) }).save()
    assert.deepEqual(await pageAt(client, pathOf(share)), none as unknown as SharedProfile)
  })

  test('an identity check counts only while it stands and has the same name', async ({
    client,
    assert,
  }) => {
    const { user } = await fullProfile()
    const share = await newShare(client, user, { shownName: 'full', parts: ['identity'] })
    const identity = async () => {
      const page = await pageAt(client, pathOf(share))
      return page!.checked.identity
    }
    assert.deepEqual(await identity(), { month: '2026-05', nameShown: true })

    const check = await IdentityVerification.findByOrFail('user_id', user.id)
    for (const nameMatch of ['differs', 'outdated', 'unknown', null] as const) {
      await check.merge({ nameMatch }).save()
      assert.isNull(await identity(), String(nameMatch))
    }
    await check.merge({ nameMatch: 'matches' }).save()
    const restore = swapIdentityProvider(null)
    assert.isNull(await identity())
    restore()

    await check.merge({ status: 'failed' }).save()
    assert.isNull(await identity())
  })

  test('availability is there only for those who are open to work', async ({ client, assert }) => {
    const { user } = await fullProfile()
    const share = await newShare(client, user, { parts: ['availability'] })
    const before = await pageAt(client, pathOf(share))
    assert.isNotEmpty(before!.availability)
    await CandidatePreference.query().where('user_id', user.id).update({ open_to_work: false })
    const after = await pageAt(client, pathOf(share))
    assert.isEmpty(after!.availability)
  })
})

test.group('A link that leads nowhere', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('ended, run out, of a deleted account and never made look the same', async ({
    client,
    assert,
  }) => {
    const [ended, late, gone] = [await createUser(), await createUser(), await createUser()]
    const shares = []
    for (const user of [ended, late, gone]) shares.push(await newShare(client, user))
    const paths = shares.map(pathOf)
    for (const path of paths) {
      const works = await open(client, path)
      works.assertStatus(200)
    }

    await endIt(client, ended, shares[0].id)
    await db
      .from('profile_shares')
      .where('id', shares[1].id)
      .update({ ends_on: dayAfter(today, -1) })
    await deleteAccount(gone)
    assert.lengthOf(await ProfileShare.query().where('user_id', gone.id), 0)

    const seen = []
    for (const path of [NOWHERE, ...paths, '/shared/not-a-token']) {
      const response = await open(client, path)
      const { date, 'x-request-id': id, 'content-length': length, ...headers } = response.headers()
      const html = response.text().replaceAll(path.slice(1), '').replaceAll(path.slice(8), '')
      seen.push({
        status: response.status(),
        // A nonce is another one each time.
        csp: String(headers['content-security-policy']).replace(/nonce-[^']+/, ''),
        robots: headers['x-robots-tag'],
        html: html
          .replace(/nonce="[^"]*"/g, '')
          .replace(/"url":"[^"]*"|&quot;url&quot;:&quot;.*?&quot;/, ''),
      })
    }
    assert.equal(seen[0].status, 404)
    for (const other of seen) assert.deepEqual(other, seen[0])
  })

  test('the last day is the whole day', async ({ client, assert }) => {
    const user = await createUser()
    const share = await newShare(client, user, { endsOn: today })
    assert.isNotNull(await pageAt(client, pathOf(share)))
  })

  test('guessing is stopped, also for a link that works', async ({ client, assert }) => {
    const user = await createUser()
    const share = await newShare(client, user)
    for (let i = 0; i < 30; i++) {
      const miss = await open(client, `${NOWHERE}${i}`)
      miss.assertStatus(404)
    }
    for (const path of [NOWHERE, pathOf(share)]) {
      const refused = await open(client, path)
      refused.assertStatus(429)
      assert.isUndefined(refused.header('set-cookie'))
      assert.equal(refused.header('referrer-policy'), 'no-referrer')
    }
    assert.equal(await visits(share), 0)
  })

  test('looking at a page that exists is not limited', async ({ client }) => {
    const share = await newShare(client, await createUser())
    for (let i = 0; i < 35; i++) {
      const response = await open(client, pathOf(share))
      response.assertStatus(200)
    }
  })
})

test.group('What goes along with the page', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('no search engine, no cache, no address for other sites, no cookie', async ({
    client,
    assert,
  }) => {
    const user = await createUser({ fullName: 'Ana Pop' })
    const share = await newShare(client, user, { shownName: 'full' })
    for (const path of [pathOf(share), NOWHERE]) {
      for (const visitor of [null, user]) {
        const request = open(client, path)
        const response = await (visitor ? request.loginAs(visitor) : request)
        assert.equal(response.header('x-robots-tag'), 'noindex, nofollow, noarchive')
        assert.equal(response.header('cache-control'), 'private, no-store')
        assert.equal(response.header('referrer-policy'), 'no-referrer')
        assert.equal(response.header('x-frame-options'), 'DENY')
        assert.include(response.header('content-security-policy')!, `default-src 'self'`)
        assert.isUndefined(response.header('set-cookie'))
        const head = response.text().split('</head>')[0]
        assert.include(head, '<meta name="robots" content="noindex, nofollow, noarchive">')
        // What a chat program shows below the link.
        assert.notInclude(head, 'Ana')
      }
    }
    const sitemap = await client.get('/sitemap.xml')
    assert.notInclude(sitemap.text(), '/shared')
    // A search engine has to be let in to read that it is not wanted.
    const robots = await client.get('/robots.txt')
    assert.notInclude(robots.text(), '/shared')
  })

  test('the token is stored as a hash and sealed, never as it is', async ({ client, assert }) => {
    const share = await newShare(client, await createUser())
    const token = pathOf(share).slice('/shared/'.length)
    assert.match(token, /^[\w-]{32}$/)
    const row = await db.from('profile_shares').where('id', share.id).first()
    assert.notInclude(JSON.stringify(row), token)
  })
})

test.group('Counting visits', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('counts strangers and other accounts, not the owner and not previews', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    const share = await newShare(client, user)
    const path = pathOf(share)
    await open(client, path)
    await open(client, path).loginAs(await createUser())
    assert.equal(await visits(share), 2)

    await open(client, path).loginAs(user)
    await client.get(path).header('user-agent', 'Slackbot-LinkExpanding 1.0')
    await open(client, path).header('sec-purpose', 'prefetch')
    await client.head(path).header('user-agent', BROWSER)
    assert.equal(await visits(share), 2)
  })

  test('nothing but the number changes', async ({ client, assert }) => {
    const share = await newShare(client, await createUser())
    const read = () => db.from('profile_shares').where('id', share.id).first()
    const before = await read()
    await open(client, pathOf(share))
    assert.deepEqual(await read(), { ...before, visits: 1 })
    assert.sameMembers(Object.keys(before), [
      'id',
      'user_id',
      'name',
      'token_hash',
      'token_sealed',
      'shows',
      'line',
      'ends_on',
      'ended_at',
      'visits',
      'created_at',
    ])
  })
})

test.group('Making and ending links', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('the owner sees the address again, the name and the count', async ({ client, assert }) => {
    const user = await createUser()
    const share = await newShare(client, user, { line: '  Hello\n there ' })
    await open(client, pathOf(share))
    const list = await client.get('/profile/shared').loginAs(user).withInertia()
    assert.deepInclude(list.inertiaProps.shares[0], {
      id: share.id,
      name: 'For the agency',
      line: 'Hello there',
      visits: 1,
      url: shareUrl(share),
      ended: null,
    })
    const html = await client.get('/profile/shared').loginAs(await createUser())
    assert.notInclude(html.text(), 'For the agency')
  })

  test('refuses what cannot be', async ({ client, assert }) => {
    const user = await createUser()
    const wrong: Array<Record<string, unknown>> = [
      { endsOn: dayAfter(today, SHARE_LIMITS.maxDays + 1) },
      { endsOn: dayAfter(today, -1) },
      { endsOn: undefined },
      { endsOn: 'never' },
      { name: '' },
      { line: 'Sign in at evil.com' },
      { line: 'x'.repeat(SHARE_LIMITS.line + 1) },
      { parts: ['email'] },
      { shownName: 'all' },
    ]
    for (const overrides of wrong) {
      const response = await make(client, user, overrides)
      response.assertStatus(302)
      const made = await ProfileShare.query().where('user_id', user.id)
      assert.lengthOf(made, 0, JSON.stringify(overrides).slice(0, 80))
    }
  })

  test('a change is checked like a new one', async ({ client, assert }) => {
    const user = await createUser()
    const share = await newShare(client, user)
    const refused = await change(client, user, share.id, { line: 'www.evil.example' })
    refused.assertStatus(302)
    await share.refresh()
    assert.isNull(share.line)
  })

  test('ending is for good and leaves nothing that leads to the page', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    const share = await newShare(client, user, { line: 'Call me' })
    for (let click = 0; click < 2; click++) {
      const response = await endIt(client, user, share.id)
      response.assertHeader('location', '/profile/shared')
    }
    await share.refresh()
    assert.isNull(share.tokenHash)
    assert.isNull(share.tokenSealed)
    assert.isNull(share.line)
    const edit = await client.get(`/profile/shared/${share.id}`).loginAs(user)
    edit.assertStatus(404)
    const changed = await change(client, user, share.id)
    changed.assertStatus(404)
    const list = await client.get('/profile/shared').loginAs(user).withInertia()
    assert.deepInclude(list.inertiaProps.shares[0], { ended: today, url: null })
  })

  test('nobody else can look at, change or end it', async ({ client, assert }) => {
    const share = await newShare(client, await createUser())
    const other = await createUser()
    const look = await client.get(`/profile/shared/${share.id}`).loginAs(other)
    look.assertStatus(404)
    const changed = await change(client, other, share.id)
    changed.assertStatus(404)
    const ended = await endIt(client, other, share.id)
    ended.assertStatus(404)
    assert.isNotNull(await pageAt(client, pathOf(share)))

    const { owner } = await createCompany()
    for (const user of [owner, await createUser({ role: 'admin' })]) {
      const refused = await make(client, user)
      refused.assertStatus(403)
    }
  })

  test('needs a confirmed address, but ending does not', async ({ client, assert }) => {
    const user = await createUser({ verified: false })
    const refused = await make(client, user)
    refused.assertHeader('location', '/verify-email')
    assert.lengthOf(await ProfileShare.query().where('user_id', user.id), 0)
  })

  test('ten at a time; an ended one makes room', async ({ client, assert }) => {
    const user = await createUser()
    for (let i = 0; i < SHARE_LIMITS.live; i++) await newShare(client, user)
    const full = await make(client, user)
    full.assertFlashMessage(
      'error',
      'You have 10 links that work, which is the limit. End one first.'
    )
    const [first] = await ProfileShare.query().where('user_id', user.id)
    await endIt(client, user, first.id)
    await newShare(client, user)
    assert.lengthOf(await ProfileShare.query().where('user_id', user.id), SHARE_LIMITS.live + 1)
  })

  test('the clock closes what ran out and deletes it a month later', async ({ client, assert }) => {
    const user = await createUser()
    const works = await newShare(client, user)
    const late = await newShare(client, user)
    const old = await newShare(client, user)
    const set = (share: ProfileShare, endsOn: string) =>
      db.from('profile_shares').where('id', share.id).update({ ends_on: endsOn })
    await set(late, dayAfter(today, -1))
    await set(old, dayAfter(today, -SHARE_LIMITS.keepDays - 2))
    await tidyShares()
    assert.isNull(await ProfileShare.find(old.id))
    await late.refresh()
    assert.isNull(late.tokenHash)
    assert.equal(late.endedAt!.toUTC().toISO(), `${today}T00:00:00.000Z`)
    assert.isNotNull(await pageAt(client, pathOf(works)))
    const list = await client.get('/profile/shared').loginAs(user).withInertia()
    assert.deepEqual(
      list.inertiaProps.shares.map((share: { ended: string | null }) => share.ended),
      ['ran_out', null]
    )
  })

  test('whoever runs the site can end one by its address', async ({ client, assert }) => {
    const share = await newShare(client, await createUser())
    ace.ui.switchMode('raw')
    try {
      const done = await ace.exec('shared:end', [`${shareUrl(share)}?utm=1`])
      done.assertSucceeded()
      const again = await ace.exec('shared:end', [shareUrl(share)!])
      again.assertFailed()
    } finally {
      ace.ui.switchMode('normal')
    }
    await share.refresh()
    assert.isNotNull(share.endedAt)
  })
})

test.group('Two clicks at once', () => {
  test('do not get past the limit together', async ({ assert, cleanup }) => {
    const user = await createUser()
    cleanup(() => removeCommitted([], [user]))
    const input = {
      name: 'Link',
      shows: { name: 'none' } as never,
      line: null,
      endsOn: dayAfter(today, 3),
    }
    for (let i = 0; i < SHARE_LIMITS.live - 1; i++) await createShare(user.id, input)
    const results = await Promise.allSettled([
      createShare(user.id, input),
      createShare(user.id, input),
    ])
    assert.lengthOf(
      results.filter((result) => result.status === 'fulfilled'),
      1
    )
    assert.lengthOf(await ProfileShare.query().where('user_id', user.id), SHARE_LIMITS.live)
  })
})
