import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import limiter from '@adonisjs/limiter/services/main'
import type { ApiClient } from '@japa/api-client'
import AuditLog from '#models/audit_log'
import CandidateProfile from '#models/candidate_profile'
import ContactRequest from '#models/contact_request'
import TalentProfile from '#models/talent_profile'
import ContactAcceptedNotification from '#mails/contact_accepted_notification'
import ContactRequestNotification from '#mails/contact_request_notification'
import type Company from '#models/company'
import type User from '#models/user'
import { companyKeys, sameCompany } from '#domain/company_key'
import type { TalentCard } from '#domain/talent'
import { addExperience, addSkill, removeExperience } from '#services/profile_service'
import {
  refreshTalentProfile,
  saveTalentSettings,
  setCompanyHidden,
  switchOff,
  switchOn,
  visibleTo,
} from '#services/talent_service'
import { addMember, createCompany, createJob, createUser } from '#tests/helpers'

type Skill = [name: string, years?: number]

/** A candidate in the pool, with a surname that must not get out. */
async function createTalent(
  options: { skills?: Skill[]; company?: string; headline?: string; country?: string } = {}
) {
  const user = await createUser({ fullName: 'Casey Secretname' })
  await CandidateProfile.create({
    userId: user.id,
    headline: options.headline ?? 'Backend developer',
    location: 'Secretcity, Netherlands',
    phone: '+31 6 1234 5678',
    summary: 'Casey Secretname, secret@example.com. I like dull pipelines.',
  })
  for (const [name, years] of options.skills ?? [['TypeScript', 6]]) {
    await addSkill(user.id, { name, years, level: 3 })
  }
  await addExperience(user.id, {
    title: 'Developer',
    company: options.company ?? 'Secretfirm BV',
    location: 'Secretplace',
    startMonth: '2020-03',
    description: 'Ran the booking system of Secretfirm.',
  })
  if (options.country) {
    await saveTalentSettings(user, { country: options.country, showEmployers: false })
  }
  await switchOn(user)
  const profile = await TalentProfile.findOrFail(user.id)
  return { user, publicId: profile.publicId }
}

/** A company that may use the pool. */
async function createHiring(name?: string) {
  const { company, owner } = await createCompany({ name })
  return { company, owner, job: await createJob(company) }
}

async function search(client: ApiClient, member: User, query = '') {
  const response = await client.get(`/employer/talent${query}`).withInertia().loginAs(member)
  response.assertStatus(200)
  return response.inertiaProps as {
    allowed: boolean
    candidates: Array<TalentCard & { asked: string | null }>
    meta: { total: number; currentPage: number; lastPage: number }
    suggestions: string[]
  }
}

/** How many people the company finds. */
async function count(client: ApiClient, member: User, query = '') {
  const { meta, candidates } = await search(client, member, query)
  if (meta.lastPage === 1 && meta.total !== candidates.length) throw new Error('total is wrong')
  return meta.total
}

const open = (client: ApiClient, member: User, id: string) =>
  client.get(`/employer/talent/${id}`).withInertia().loginAs(member).redirects(0)

async function statusOf(client: ApiClient, user: User, url: string) {
  const response = await client.get(url).loginAs(user).redirects(0)
  return response.status()
}

function send(client: ApiClient, user: User, method: 'post' | 'put', url: string, body = {}) {
  return client[method](url).json(body).withCsrfToken().loginAs(user).redirects(0)
}

test.group('Talent pool: the switch', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('off for everybody until they say yes', async ({ client, assert }) => {
    const { owner } = await createHiring()
    const user = await createUser()
    await addSkill(user.id, { name: 'TypeScript' })

    // Looking at the page and saving settings is not a yes.
    const page = await client.get('/profile/visibility').withInertia().loginAs(user)
    assert.isNull(page.inertiaProps.visibleSince)
    await send(client, user, 'put', '/profile/visibility', { showEmployers: false })
    const { publicId } = await TalentProfile.findOrFail(user.id)
    assert.equal(await count(client, owner), 0)
    assert.equal(await statusOf(client, owner, `/employer/talent/${publicId}`), 404)

    // The box about the preview is part of it.
    await send(client, user, 'post', '/profile/visibility/on')
    assert.equal(await count(client, owner), 0)

    await send(client, user, 'post', '/profile/visibility/on', { confirm: true })
    assert.equal(await count(client, owner), 1)
    assert.equal(await statusOf(client, owner, `/employer/talent/${publicId}`), 200)

    await send(client, user, 'post', '/profile/visibility/off')
    assert.equal(await count(client, owner), 0)
    assert.equal(await statusOf(client, owner, `/employer/talent/${publicId}`), 404)
    const row = await db.from('talent_profiles').where('user_id', user.id).first()
    assert.equal(row.search_text, '')
  })

  test('needs a confirmed email, also later', async ({ client, assert }) => {
    const { owner } = await createHiring()
    const newcomer = await createUser({ verified: false })
    await addSkill(newcomer.id, { name: 'Go' })
    await send(client, newcomer, 'post', '/profile/visibility/on', { confirm: true })
    assert.equal(await count(client, owner), 0)

    const { user } = await createTalent()
    assert.equal(await count(client, owner), 1)
    await user.merge({ emailVerifiedAt: null }).save()
    assert.equal(await count(client, owner), 0)
  })

  test('the preview is what the company gets', async ({ client, assert }) => {
    const { owner } = await createHiring()
    const { user, publicId } = await createTalent()
    const page = await client.get('/profile/visibility').withInertia().loginAs(user)
    const shown = await open(client, owner, publicId)
    assert.deepEqual(page.inertiaProps.preview, shown.inertiaProps.candidate)
  })

  test('employers and strangers do not get to the candidate pages', async ({ client }) => {
    const { owner } = await createHiring()
    const response = await client.get('/profile/visibility').loginAs(owner)
    response.assertStatus(403)
    const guest = await client.get('/employer/talent').redirects(0)
    guest.assertStatus(302)
    const candidate = await client.get('/employer/talent').loginAs(await createUser())
    candidate.assertStatus(403)
  })
})

test.group('Talent pool: what a company sees', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('nothing in the page tells who it is', async ({ client, assert }) => {
    const { owner } = await createHiring()
    const { user, publicId } = await createTalent()

    const list = await client.get('/employer/talent').loginAs(owner)
    const profile = await client.get(`/employer/talent/${publicId}`).loginAs(owner)
    for (const page of [list, profile]) {
      page.assertStatus(200)
      assert.include(page.text(), publicId)
      assert.notMatch(page.text(), /secret(?!-password)|12345678|1234 5678/i)
      assert.notInclude(page.text(), user.email)
    }
    const { candidates } = await search(client, owner)
    assert.notProperty(candidates[0], 'summary')
    assert.notInclude(JSON.stringify(candidates), 'booking')
    // Nor is the internal id in the props.
    const shown = await open(client, owner, publicId)
    assert.notInclude(JSON.stringify(shown.inertiaProps.candidate), `:${user.id},`)
  })

  test('only with an open advert', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const { publicId } = await createTalent()
    const denied = async () => {
      const page = await search(client, owner)
      assert.isFalse(page.allowed)
      assert.notProperty(page, 'candidates')
      const response = await open(client, owner, publicId)
      assert.equal(response.header('location'), '/employer/talent')
    }
    await denied()
    const job = await createJob(company, { status: 'draft' })
    await denied()
    await job.merge({ status: 'published', expiresAt: DateTime.now().minus({ minutes: 1 }) }).save()
    await denied()
    await job.merge({ expiresAt: DateTime.now().plus({ days: 1 }) }).save()
    const page = await search(client, owner)
    assert.isTrue(page.allowed)
    await company.merge({ suspendedAt: DateTime.now() }).save()
    await denied()
  })

  test('opening a profile is in the audit log, a list is not', async ({ client, assert }) => {
    const { company, owner } = await createHiring()
    const { user, publicId } = await createTalent()
    await search(client, owner)
    const log = () => AuditLog.query().where('company_id', company.id)
    assert.lengthOf(await log(), 0)
    await open(client, owner, publicId)
    const [entry, ...others] = await log()
    assert.lengthOf(others, 0)
    assert.equal(entry.action, 'talent.view')
    assert.isNull(entry.subjectId)
    assert.deepEqual(entry.meta, { profile: publicId })
    assert.notInclude(JSON.stringify(entry), user.email)
  })

  test('a company opens so many profiles a day, whoever opens them', async ({ client, assert }) => {
    const { company, owner } = await createHiring()
    const colleague = await addMember(company)
    const { publicId } = await createTalent()
    const counter = limiter.use({ requests: 200, duration: '1 day' })
    await counter.set(`talent_views_talent_views:${company.id}`, 199, '1 day')
    assert.equal(await statusOf(client, owner, `/employer/talent/${publicId}`), 200)
    const refused = await client.get(`/employer/talent/${publicId}`).loginAs(colleague)
    refused.assertStatus(429)
  })
})

test.group('Talent pool: search', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('by skill, years, country and words', async ({ client, assert }) => {
    const { owner } = await createHiring()
    const cpp = await createTalent({ skills: [['C++', 8], ['PostgreSQL']], country: 'NL' })
    const c = await createTalent({
      skills: [
        ['C', 2],
        ['PostgreSQL', 3],
      ],
      country: 'RO',
    })
    const designer = await createTalent({
      skills: [['Figma', 4]],
      headline: 'Designer of planning screens',
      country: 'DE',
    })
    const ids = async (query: string) => {
      const { candidates, meta } = await search(client, owner, query)
      assert.equal(meta.total, candidates.length)
      return candidates.map((candidate) => candidate.id)
    }

    // The newest in the pool first. Set here, because a clock can be put back.
    for (const [index, { user }] of [cpp, c, designer].entries()) {
      const row = await TalentProfile.findOrFail(user.id)
      await row.merge({ visibleSince: DateTime.now().minus({ days: 3 - index }) }).save()
    }
    assert.deepEqual(await ids(''), [designer.publicId, c.publicId, cpp.publicId])
    assert.deepEqual(await ids('?skills=c%2B%2B'), [cpp.publicId])
    assert.deepEqual(await ids('?skills=C'), [c.publicId])
    assert.deepEqual(await ids('?skills=postgresql'), [c.publicId, cpp.publicId])
    assert.deepEqual(await ids('?skills=PostgreSQL,C'), [c.publicId])
    assert.deepEqual(await ids('?skills=postgresql&years=3'), [c.publicId])
    assert.deepEqual(await ids('?skills=C&years=3'), [])
    assert.deepEqual(await ids('?skills=Cobol'), [])
    assert.deepEqual(await ids('?country=NL'), [cpp.publicId])
    assert.deepEqual(await ids('?q=planning+screen'), [designer.publicId])
    assert.deepEqual(await ids('?q=pipelines+-figma'), [c.publicId, cpp.publicId])
    assert.lengthOf(await ids('?q=the'), 3)
  })

  test('hidden text is not found either', async ({ client, assert }) => {
    const { owner } = await createHiring()
    await createTalent({ skills: [['Go'], ['Casey Secretname']] })
    for (const query of [
      'q=secretname',
      'q=casey',
      'q=secretfirm',
      'q=secretcity',
      'q=secret%40example.com',
      'q=removed',
      'skills=Casey+Secretname',
    ]) {
      assert.equal(await count(client, owner, `?${query}`), 0, query)
    }
    assert.equal(await count(client, owner, '?q=booking&skills=go'), 1)
  })

  test('keeps up with the profile', async ({ client, assert }) => {
    const { owner } = await createHiring()
    const { user } = await createTalent()
    const total = (query: string) => count(client, owner, query)

    await send(client, user, 'put', '/profile', {
      fullName: 'Robin Newname',
      headline: 'Gardener, once called Secretname, now Newname',
    })
    assert.equal(await total('?q=gardener'), 1)
    assert.equal(await total('?q=pipelines'), 0)
    assert.equal(await total('?q=newname'), 0)

    await send(client, user, 'post', '/profile/skills', { name: 'Pruning' })
    assert.equal(await total('?q=pruning'), 1)

    await saveTalentSettings(user, { country: null, showEmployers: true })
    assert.equal(await total('?q=secretfirm'), 1)
  })

  test('only skills of open adverts are suggested', async ({ client, assert }) => {
    const { owner } = await createHiring()
    await createTalent({ skills: [['Underwater basket weaving']] })
    const { suggestions } = await search(client, owner)
    assert.deepEqual(suggestions, [])
    assert.equal(await count(client, owner, '?skills=underwater+basket+weaving'), 1)
  })

  test('pages of twenty, without anybody twice', async ({ client, assert }) => {
    const { owner } = await createHiring()
    for (let i = 0; i < 21; i++) await createTalent()
    // All at the same moment, so the order needs a second key.
    await db.from('talent_profiles').update({ visible_since: new Date() })
    const first = await search(client, owner)
    const second = await search(client, owner, '?page=2')
    assert.deepEqual([first.candidates.length, second.candidates.length], [20, 1])
    assert.deepEqual(first.meta, { total: 21, currentPage: 1, lastPage: 2 })
    const ids = [...first.candidates, ...second.candidates].map((candidate) => candidate.id)
    assert.lengthOf([...new Set(ids)], 21)
  }).timeout(20_000)
})

test.group('Talent pool: hiding from a company', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('the companies in the experience do not find them', async ({ client, assert }) => {
    const current = await createHiring('Meridian Bikes')
    const other = await createHiring('Quayside Freight')
    const { user, publicId } = await createTalent({ company: 'MERIDIAN BIKES B.V.' })

    // Neither a result nor a count, and the address is a plain 404.
    const page = await search(client, current.owner, '?q=developer')
    assert.deepEqual(page.candidates, [])
    assert.deepEqual(page.meta, { total: 0, currentPage: 1, lastPage: 1 })
    const known = await open(client, current.owner, publicId)
    const unknown = await open(client, current.owner, crypto.randomUUID())
    known.assertStatus(404)
    unknown.assertStatus(404)
    const refused = await send(
      client,
      current.owner,
      'post',
      `/employer/talent/${publicId}/requests`,
      { jobId: current.job.id, message: 'We would like to talk to you.' }
    )
    refused.assertStatus(404)
    assert.equal(await count(client, other.owner), 1)

    // A new name does not help.
    await current.company.merge({ name: 'Totally Different' }).save()
    assert.equal(await count(client, current.owner), 0)

    // The candidate decides otherwise, and that outlives a change.
    await send(client, user, 'put', '/profile/visibility/companies', {
      name: 'Meridian Bikes',
      hidden: false,
    })
    await addSkill(user.id, { name: 'Go' })
    assert.equal(await count(client, current.owner), 1)

    // Any other company can be added and removed.
    const choose = (hidden: boolean) =>
      send(client, user, 'put', '/profile/visibility/companies', {
        name: 'quayside freight ltd',
        hidden,
      })
    await choose(true)
    assert.equal(await count(client, other.owner), 0)
    await choose(false)
    assert.equal(await count(client, other.owner), 1)
  })

  test('a new job hides from that company at once', async ({ client, assert }) => {
    const { owner } = await createHiring('Nordwind')
    const { user } = await createTalent()
    assert.equal(await count(client, owner), 1)
    const job = await addExperience(user.id, {
      title: 'Developer',
      company: 'Nordwind GmbH',
      startMonth: '2026-01',
    })
    assert.equal(await count(client, owner), 0)
    await removeExperience(user.id, job.id)
    assert.equal(await count(client, owner), 1)
  })

  test('the query and sameCompany agree', async ({ assert }) => {
    const { user } = await createTalent({ company: 'Self-employed' })
    const names = ['Acme', 'Acme Germany GmbH', 'Acmebank', 'Bank', 'Bank of Acme', '日本電気']
    for (const hidden of names) {
      await setCompanyHidden(user, hidden, true)
      const row = await TalentProfile.findOrFail(user.id)
      assert.lengthOf(row.hiddenKeys, 1)
      for (const name of names) {
        const company = { name, slug: 'some-slug' } as Company
        const found = await visibleTo(company).where('user_id', user.id).first()
        const expected = companyKeys(company).some((key) => sameCompany(key, row.hiddenKeys[0]))
        assert.equal(found === null, expected, `${name} looks for somebody hiding from ${hidden}`)
      }
      await setCompanyHidden(user, hidden, false)
    }
  })
})

test.group('Contact requests', (group) => {
  group.each.setup(async () => {
    const rollback = await testUtils.db().withGlobalTransaction()
    mail.fake()
    return rollback
  })
  group.each.teardown(() => mail.restore())

  const message = 'Your work on bookings is close to what we do.'

  function ask(client: ApiClient, member: User, publicId: string, jobId: number, text = message) {
    return send(client, member, 'post', `/employer/talent/${publicId}/requests`, {
      jobId,
      message: text,
    })
  }

  async function rows(client: ApiClient, member: User) {
    const page = await client.get('/employer/contact-requests').withInertia().loginAs(member)
    return (page.inertiaProps as { requests: Array<Record<string, any>> }).requests
  }

  test('from asking to the contact details', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { company, owner, job } = await createHiring()
    const { user, publicId } = await createTalent()
    const applicationsBefore = await db.from('applications').count('* as total').first()

    const asked = await ask(client, owner, publicId, job.id)
    assert.equal(asked.header('location'), '/employer/contact-requests')
    const request = await ContactRequest.findByOrFail('candidate_id', user.id)
    mails.assertQueued(ContactRequestNotification, (sent) => {
      sent.message.assertTextIncludes(`/contact-requests/${request.id}`)
      // What the employer wrote is on the page only.
      return sent.message.hasTo(user.email) && !JSON.stringify(sent.message).includes(message)
    })

    const waiting = await client.get('/employer/contact-requests').loginAs(owner)
    assert.notMatch(waiting.text(), /secretname/i)
    assert.notInclude(waiting.text(), user.email)
    const [before] = await rows(client, owner)
    assert.isNull(before.shared)

    const page = await client.get(`/contact-requests/${request.id}`).withInertia().loginAs(user)
    assert.include(page.inertiaProps.request, { status: 'pending', message })

    await send(client, user, 'post', `/contact-requests/${request.id}/accept`)
    const [row] = await rows(client, owner)
    assert.equal(row.status, 'accepted')
    // The phone number was not ticked.
    assert.deepEqual(row.shared, {
      name: 'Casey Secretname',
      email: user.email,
      phone: null,
      cv: null,
    })
    mails.assertQueued(ContactAcceptedNotification, (sent) => sent.message.hasTo(owner.email))

    // No application comes out of it, and the log has no name.
    assert.deepEqual(await db.from('applications').count('* as total').first(), applicationsBefore)
    const log = await AuditLog.query().where('company_id', company.id)
    assert.deepEqual(
      log.map((entry) => entry.action),
      ['talent.ask']
    )
    assert.notInclude(JSON.stringify(log), user.email)

    // Another company sees none of it.
    const other = await createHiring()
    assert.lengthOf(await rows(client, other.owner), 0)
  })

  test('the phone and the CV only when ticked, the CV for that company', async ({
    client,
    assert,
  }) => {
    const { owner, job } = await createHiring()
    const stranger = await createHiring()
    const { user, publicId } = await createTalent()
    await client
      .post('/profile/cv')
      .file('cv', 'tests/fixtures/cv.pdf')
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    await ask(client, owner, publicId, job.id)
    const request = await ContactRequest.findByOrFail('candidate_id', user.id)
    await send(client, user, 'post', `/contact-requests/${request.id}/accept`, {
      phone: true,
      cv: true,
    })
    const [row] = await rows(client, owner)
    assert.equal(row.shared.phone, '+31 6 1234 5678')
    assert.equal(await statusOf(client, owner, row.shared.cv.url), 200)
    assert.equal(await statusOf(client, stranger.owner, row.shared.cv.url), 404)

    // The copy goes with the account, and so does the request.
    const { sharedCvPath } = await ContactRequest.findOrFail(request.id)
    const { cvExists } = await import('#services/cv_storage')
    assert.isTrue(await cvExists(sharedCvPath!))
    await send(client, user, 'post', '/account/delete', { password: 'secret-password' })
    assert.isFalse(await cvExists(sharedCvPath!))
    assert.lengthOf(await rows(client, owner), 0)
    for (const table of ['talent_profiles', 'talent_company_choices']) {
      assert.lengthOf(await db.from(table).where('user_id', user.id), 0)
    }
  })

  test('a no is "not interested", and holds for every advert', async ({ client, assert }) => {
    const { company, owner, job } = await createHiring()
    const second = await createJob(company)
    const { user, publicId } = await createTalent()
    await ask(client, owner, publicId, job.id)
    const request = await ContactRequest.findByOrFail('candidate_id', user.id)
    await send(client, user, 'post', `/contact-requests/${request.id}/decline`)

    const [row] = await rows(client, owner)
    assert.equal(row.status, 'declined')
    assert.isNull(row.shared)
    assert.notProperty(row, 'answeredAt')
    await ask(client, owner, publicId, second.id)
    assert.lengthOf(await ContactRequest.all(), 1)

    // The answer stands.
    await send(client, user, 'post', `/contact-requests/${request.id}/accept`)
    await request.refresh()
    assert.equal(request.status, 'declined')
    assert.isNull(request.sharedEmail)
  })

  test('one per person and advert, about an open advert of their own', async ({
    client,
    assert,
  }) => {
    const { company, owner, job } = await createHiring()
    const stranger = await createHiring()
    const draft = await createJob(company, { status: 'draft' })
    const closed = await createJob(company, { status: 'closed' })
    const { publicId } = await createTalent()
    for (const jobId of [stranger.job.id, draft.id, closed.id, 999_999]) {
      await ask(client, owner, publicId, jobId)
      assert.lengthOf(await ContactRequest.all(), 0)
    }
    await ask(client, owner, publicId, job.id, 'Too short')
    assert.lengthOf(await ContactRequest.all(), 0)

    await ask(client, owner, publicId, job.id)
    await ask(client, await addMember(company), publicId, job.id)
    assert.lengthOf(await ContactRequest.all(), 1)

    await stranger.company.merge({ suspendedAt: DateTime.now() }).save()
    await ask(client, stranger.owner, publicId, stranger.job.id)
    assert.lengthOf(await ContactRequest.all(), 1)
  })

  test('twenty a day for the whole company', async ({ client, assert }) => {
    const { company, owner, job } = await createHiring()
    const colleague = await addMember(company)
    const { publicId } = await createTalent()
    const earlier = []
    for (let i = 0; i < 20; i++) {
      const { id } = await createUser()
      earlier.push({
        candidate_id: id,
        company_id: company.id,
        job_id: job.id,
        message,
        expires_at: DateTime.now().plus({ days: 14 }).toSQL(),
        created_at: DateTime.now().minus({ hours: 23 }).toSQL(),
      })
    }
    await db.table('contact_requests').multiInsert(earlier)
    await ask(client, colleague, publicId, job.id)
    assert.lengthOf(await ContactRequest.all(), 20)

    await db
      .from('contact_requests')
      .update({ created_at: DateTime.now().minus({ hours: 25 }).toSQL() })
    await ask(client, owner, publicId, job.id)
    assert.lengthOf(await ContactRequest.all(), 21)
  }).timeout(20_000)

  test('switching off ends what is open and keeps what was shared', async ({ client, assert }) => {
    const yes = await createHiring()
    const waiting = await createHiring()
    const { user, publicId } = await createTalent()
    await ask(client, yes.owner, publicId, yes.job.id)
    const accepted = await ContactRequest.findByOrFail('company_id', yes.company.id)
    await send(client, user, 'post', `/contact-requests/${accepted.id}/accept`)
    await ask(client, waiting.owner, publicId, waiting.job.id)

    await switchOff(user)
    const [kept] = await rows(client, yes.owner)
    assert.equal(kept.shared.email, user.email)
    const [ended] = await rows(client, waiting.owner)
    assert.include(ended, { status: 'ended', profile: null, shared: null })

    const request = await ContactRequest.findByOrFail('company_id', waiting.company.id)
    await send(client, user, 'post', `/contact-requests/${request.id}/accept`)
    await request.refresh()
    assert.equal(request.status, 'ended')
    assert.isNull(request.sharedEmail)
  })

  test('hiding from the company looks the same to it', async ({ client, assert }) => {
    const { company, owner, job } = await createHiring('Nordwind')
    const { user, publicId } = await createTalent()
    await ask(client, owner, publicId, job.id)
    await setCompanyHidden(user, 'Nordwind AG', true)
    const [row] = await rows(client, owner)
    assert.include(row, { status: 'ended', profile: null, shared: null })
    const stored = await ContactRequest.findByOrFail('company_id', company.id)
    assert.equal(stored.status, 'ended')
  })

  test('nothing is shared after the last day or with a closed advert', async ({
    client,
    assert,
  }) => {
    const { owner, job } = await createHiring()
    const { user, publicId } = await createTalent()
    await ask(client, owner, publicId, job.id)
    const request = await ContactRequest.findByOrFail('candidate_id', user.id)
    const accept = async () => {
      await send(client, user, 'post', `/contact-requests/${request.id}/accept`)
      await request.refresh()
      assert.isNull(request.sharedEmail)
      return request.status
    }

    await job.merge({ status: 'closed' }).save()
    assert.equal(await accept(), 'pending')

    await job.merge({ status: 'published' }).save()
    await request.merge({ expiresAt: DateTime.now().minus({ minutes: 1 }) }).save()
    const [row] = await rows(client, owner)
    assert.equal(row.status, 'ended')
    assert.equal(await accept(), 'pending')

    const { endOldRequests } = await import('#services/contact_request_service')
    assert.equal(await endOldRequests(), 1)
    assert.equal(await endOldRequests(), 0)
    assert.equal(await accept(), 'ended')
  })

  test('a request of somebody else is not found', async ({ client, assert }) => {
    const { owner, job } = await createHiring()
    const { user, publicId } = await createTalent()
    await ask(client, owner, publicId, job.id)
    const request = await ContactRequest.findByOrFail('candidate_id', user.id)
    const other = await createUser()
    const url = `/contact-requests/${request.id}`
    assert.equal(await statusOf(client, other, url), 404)
    for (const answer of ['accept', 'decline']) {
      const response = await send(client, other, 'post', `${url}/${answer}`)
      response.assertStatus(404)
    }
    assert.equal(await statusOf(client, owner, url), 403)
    await request.refresh()
    assert.equal(request.status, 'pending')
  })

  test('refreshing somebody who is not in the pool does nothing', async ({ assert }) => {
    const user = await createUser()
    await refreshTalentProfile(user.id)
    assert.isNull(await TalentProfile.find(user.id))
  })
})
