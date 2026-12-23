import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import encryption from '@adonisjs/core/services/encryption'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import env from '#start/env'
import Application from '#models/application'
import CandidateLink from '#models/candidate_link'
import CvImport from '#models/cv_import'
import User from '#models/user'
import { deleteAccount } from '#services/account_deletion'
import { deleteOldCvImports } from '#services/cv_import_service'
import { addSkill, loadStructuredProfile } from '#services/profile_service'
import { CLIENT, githubStandIn, type StandInRepository } from '#tests/github_stand_in'
import { createCompany, createJob, createUser, drainJobs } from '#tests/helpers'

const PAGE = '/profile/github'
const CALLBACK = `${PAGE}/callback`

const REPOSITORIES: StandInRepository[] = [
  {
    name: 'api',
    languages: { Go: 90_000, Shell: 9_000 },
    created: '2019-03-05T10:00:00Z',
    pushed: '2026-11-02T10:00:00Z',
  },
  { name: 'old-site', languages: { TypeScript: 8_000 }, archived: true },
  { name: 'linux', languages: { C: 900_000_000 }, fork: true },
  { name: 'empty', size: 0, pushed: null },
]

test.group('Suggestions from GitHub', (group) => {
  let github: Awaited<ReturnType<typeof githubStandIn>>

  group.setup(async () => {
    github = await githubStandIn()
    return () => github.close()
  })
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    github.reset()
    github.state.repositories = REPOSITORIES
    env.set('GITHUB_CLIENT_ID', CLIENT.id)
    env.set('GITHUB_CLIENT_SECRET', CLIENT.secret)
    env.set('GITHUB_URL', github.base)
    env.set('GITHUB_API_URL', github.base)
    return () => {
      env.set('GITHUB_CLIENT_ID', '')
      env.set('GITHUB_CLIENT_SECRET', '')
    }
  })

  /** Presses the button; answers where it leads and what the session has. */
  async function connect(client: ApiClient, candidate: User) {
    const response = await client
      .post(`${PAGE}/connect`)
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    response.assertStatus(302)
    return { url: new URL(response.header('location')!), pending: response.session() }
  }

  function comeBack(client: ApiClient, candidate: User, session: any, query: object) {
    return client
      .get(CALLBACK)
      .qs(query)
      .withSession({ github_connection: session.github_connection })
      .loginAs(candidate)
      .redirects(0)
  }

  /** All of it, as a person would do it, until the worker is done. */
  async function throughGithub(client: ApiClient, candidate: User) {
    const { url, pending } = await connect(client, candidate)
    const code = github.give(url.searchParams.get('code_challenge')!)
    const state = url.searchParams.get('state')!
    const response = await comeBack(client, candidate, pending, { code, state })
    response.assertHeader('location', PAGE)
    await drainJobs()
    return { code, state, pending }
  }

  async function propsOf(client: ApiClient, candidate: User) {
    const page = await client.get(PAGE).withInertia().loginAs(candidate)
    page.assertInertiaComponent('candidate/github_import')
    return page.inertiaProps as any
  }

  const save = (client: ApiClient, candidate: User, body: object) =>
    client
      .put(PAGE)
      .json({ basics: {}, skills: [], experiences: [], educations: [], links: [], ...body })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)

  const rowOf = (candidate: User) => CvImport.findBy('user_id', candidate.id)

  test('asks for no scope, with a state and a PKCE challenge', async ({ client, assert }) => {
    const { url, pending } = await connect(client, await createUser())
    const query = Object.fromEntries(url.searchParams)
    assert.equal(url.origin + url.pathname, `${github.base}/login/oauth/authorize`)
    assert.notProperty(query, 'scope')
    assert.include(query, {
      client_id: CLIENT.id,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    })
    assert.match(query.redirect_uri, /^http.*\/profile\/github\/callback$/)
    assert.isAtLeast(query.state.length, 40)
    // The verifier stays here.
    assert.notInclude(url.href, pending.github_connection.verifier)
  })

  test('reads, ends the access, and saves only what was ticked', async ({ client, assert }) => {
    const candidate = await createUser()
    await throughGithub(client, candidate)

    // Nothing is on the profile yet, and there is no token any more.
    assert.deepEqual(await loadStructuredProfile(candidate.id), {
      skills: [],
      experiences: [],
      educations: [],
    })
    assert.equal(github.state.tokens.size, 0)
    const paths = github.state.calls.map((call) => `${call.method} ${call.path.split('?')[0]}`)
    assert.equal(paths.at(-1), `DELETE /applications/${CLIENT.id}/grant`)
    assert.notInclude(paths.join(), 'linux')
    assert.notInclude(paths.join(), '/empty/')
    for (const { headers, path } of github.state.calls.filter((call) => /repos/.test(call.path))) {
      assert.equal(headers['x-github-api-version'], '2026-03-10', path)
      assert.match(headers.authorization!, /^Bearer gho_/)
    }

    const { current, review } = await propsOf(client, candidate)
    assert.equal(current.status, 'ready')
    assert.deepEqual(
      review.skills.map((item: any) => [item.values, item.ticked]),
      [
        [{ name: 'Go', level: null, years: null }, true],
        [{ name: 'TypeScript', level: null, years: null }, true],
        [{ name: 'Shell', level: null, years: null }, false],
      ]
    )
    assert.include(review.skills[0].evidence, { main: 1, from: '2019-03', until: '2026-11' })
    assert.include(review.remarks.join(' '), '2 public repositories')
    assert.include(review.remarks.join(' '), '1 fork')
    assert.lengthOf(review.links, 1)
    assert.include(review.links[0], {
      url: `${github.base}/mara-codes`,
      confirmed: DateTime.utc().toFormat('yyyy-MM'),
      elsewhere: false,
    })

    const [go] = review.skills
    const saved = await save(client, candidate, {
      id: current.id,
      skills: [{ key: go.key, values: { ...go.values, years: 6 } }],
      // Another address cannot be smuggled in: only the key counts.
      links: ['link0', 'link7'],
    })
    saved.assertHeader('location', '/profile')
    const profile = await loadStructuredProfile(candidate.id)
    assert.lengthOf(profile.skills, 1)
    assert.include(profile.skills[0], { name: 'Go', level: null, years: 6, source: 'github' })
    assert.lengthOf(profile.links!, 1)
    assert.equal(profile.links![0].url, `${github.base}/mara-codes`)
    assert.isNull(await rowOf(candidate))
  })

  test('without the two variables there is nothing to connect', async ({ client, assert }) => {
    env.set('GITHUB_CLIENT_SECRET', '')
    const candidate = await createUser()
    const page = await client.get(PAGE).loginAs(candidate).redirects(0)
    page.assertHeader('location', '/profile')
    const post = await client
      .post(`${PAGE}/connect`)
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    post.assertHeader('location', '/profile')
    const profile = await client.get('/profile').withInertia().loginAs(candidate)
    assert.isFalse((profile.inertiaProps as any).sources.github.available)
  })

  test('employers cannot connect, and nobody without signing in', async ({ client }) => {
    const { owner } = await createCompany()
    const refused = await client.get(PAGE).loginAs(owner).redirects(0)
    refused.assertStatus(403)
    const away = await client.get(CALLBACK).qs({ code: 'a', state: 'b' }).redirects(0)
    away.assertStatus(302)
  })

  test('an answer that this browser did not ask for connects nothing', async ({
    client,
    assert,
  }) => {
    const victim = await createUser()
    const attacker = await createUser()
    const theirs = await connect(client, attacker)
    const code = github.give(theirs.url.searchParams.get('code_challenge')!)
    const state = theirs.url.searchParams.get('state')!

    // The attacker's link, opened by somebody with no connection under way,
    // with one of their own, and in a browser where the attacker was signed in.
    const mine = await connect(client, victim)
    const attempts = [
      await comeBack(client, victim, {}, { code, state }),
      await comeBack(client, victim, mine.pending, { code, state }),
      await comeBack(client, victim, mine.pending, { code }),
      await comeBack(client, victim, theirs.pending, { code, state }),
    ]
    const old = {
      github_connection: {
        ...mine.pending.github_connection,
        startedAt: Date.now() - 11 * 60_000,
      },
    }
    attempts.push(
      await comeBack(client, victim, old, { code, state: mine.url.searchParams.get('state')! })
    )
    for (const response of attempts) {
      response.assertHeader('location', PAGE)
      assert.include(response.flashMessage('error'), 'does not belong')
    }
    assert.isNull(await rowOf(victim))
    assert.lengthOf(github.state.calls, 0)
  })

  test('a state works once', async ({ client, assert }) => {
    const candidate = await createUser()
    const { url, pending } = await connect(client, candidate)
    const state = url.searchParams.get('state')!
    const response = await comeBack(client, candidate, pending, { state, code: 'x' })
    assert.notProperty(response.session(), 'github_connection')
  })

  test('saying no at GitHub', async ({ client, assert }) => {
    const candidate = await createUser()
    const { url, pending } = await connect(client, candidate)
    const response = await comeBack(client, candidate, pending, {
      error: 'access_denied',
      error_description: 'Some text from outside',
      state: url.searchParams.get('state')!,
    })
    assert.include(response.flashMessage('error'), 'did not allow')
    assert.isNull(await rowOf(candidate))
  })

  test('a stolen code is worth nothing without the verifier', async ({ client, assert }) => {
    const candidate = await createUser()
    const { url, pending } = await connect(client, candidate)
    const other = github.give('the challenge of somebody else')
    await comeBack(client, candidate, pending, {
      code: other,
      state: url.searchParams.get('state')!,
    })
    await drainJobs()
    const row = await rowOf(candidate)
    assert.equal(row!.status, 'failed')
    assert.include(row!.error, 'connect again')
    assert.notInclude(row!.error, 'Do not show me')
  })

  test('the code waits encrypted, and the job forgets it', async ({ client, assert }) => {
    const candidate = await createUser()
    const { url, pending } = await connect(client, candidate)
    const code = github.give(url.searchParams.get('code_challenge')!)
    const state = url.searchParams.get('state')!
    await comeBack(client, candidate, pending, { code, state })
    const job = await db.from('background_jobs').where('kind', 'github_import').firstOrFail()
    assert.equal(job.user_id, candidate.id)
    assert.notInclude(JSON.stringify(job), code)
    assert.isNull(encryption.decrypt(job.payload.grant))
    await drainJobs()
    const done = await db.from('background_jobs').where('id', job.id).firstOrFail()
    assert.equal(done.status, 'done')
    assert.isNull(done.payload)
  })

  test('a token revoked in the middle leaves the profile alone', async ({ client, assert }) => {
    const candidate = await createUser()
    await addSkill(candidate.id, { name: 'Go', level: 3 })
    github.state.intercept = ({ path }) => {
      if (/languages$/.test(path)) github.state.tokens.clear()
      return false
    }
    await throughGithub(client, candidate)
    const { current, review } = await propsOf(client, candidate)
    assert.equal(current.status, 'failed')
    assert.include(current.error, 'withdrawn')
    assert.isNull(review)
    const { skills } = await loadStructuredProfile(candidate.id)
    assert.lengthOf(skills, 1)

    // And connecting again works.
    github.state.intercept = null
    await throughGithub(client, candidate)
    const again = await propsOf(client, candidate)
    assert.include(again.review.known, 'Go')
  })

  test('{0} from GitHub: {3}')
    .with([
      ['429', 429, {}, 'too many requests'],
      ['403 with nothing left', 403, { 'x-ratelimit-remaining': '0' }, 'too many requests'],
      ['500', 500, {}, 'did not answer'],
      ['410', 410, {}, 'does not accept this site'],
    ] as Array<[string, number, Record<string, string>, string]>)
    .run(async ({ client, assert }, [, status, headers, message]) => {
      const candidate = await createUser()
      github.state.intercept = ({ path }, response) => {
        if (!/languages$/.test(path)) return false
        response.writeHead(status, headers).end('{}')
        return true
      }
      await throughGithub(client, candidate)
      const row = await rowOf(candidate)
      assert.equal(row!.status, 'failed')
      assert.include(row!.error, message)
      // The access is ended all the same.
      assert.equal(github.state.tokens.size, 0)
    })

  test('one failed request is made again, one blocked repository left out', async ({
    client,
    assert,
  }) => {
    const candidate = await createUser()
    github.state.repositories = [
      ...REPOSITORIES,
      { name: 'blocked', status: 451, languages: {} },
      { name: 'only-text', languages: {} },
    ]
    let failures = 1
    github.state.intercept = ({ path }, response) => {
      if (!path.startsWith('/user/') && path !== '/user') return false
      if (failures-- <= 0) return false
      response.writeHead(502).end('<html>')
      return true
    }
    await throughGithub(client, candidate)
    const { review } = await propsOf(client, candidate)
    const remarks = review.remarks.join(' ')
    assert.include(remarks, '2 public repositories')
    assert.include(remarks, '2 empty ones')
    assert.include(remarks, 'no answer about 1 repository')
  })

  test('when GitHub does not take the access back, it says so', async ({ client, assert }) => {
    const candidate = await createUser()
    github.state.intercept = ({ method }, response) => {
      if (method !== 'DELETE') return false
      response.writeHead(500).end()
      return true
    }
    await throughGithub(client, candidate)
    const { review } = await propsOf(client, candidate)
    assert.include(review.remarks.at(-1), 'Settings, Applications')
    // Not anywhere in the database either.
    const row = await rowOf(candidate)
    assert.notInclude(JSON.stringify(row!.suggestions), 'gho_')
  })

  test('many repositories: pages, and only the latest hundred', async ({ client, assert }) => {
    const candidate = await createUser()
    github.state.repositories = Array.from({ length: 230 }, (_, index) => ({
      name: `repository-${index}`,
      languages: { Go: 5000 },
    }))
    await throughGithub(client, candidate)
    const lists = github.state.calls.filter(({ path }) => path.startsWith('/users/'))
    assert.lengthOf(lists, 3)
    assert.lengthOf(
      github.state.calls.filter(({ path }) => path.endsWith('/languages')),
      100
    )
    const { review } = await propsOf(client, candidate)
    assert.include(review.remarks.join(' '), '130 more were not read')
    assert.equal(review.skills[0].evidence.main, 100)
  })

  test('one GitHub account confirms one profile, the last one', async ({ client, assert }) => {
    const [first, second] = [await createUser(), await createUser()]
    for (const candidate of [first, second]) {
      await throughGithub(client, candidate)
      const { current, review } = await propsOf(client, candidate)
      assert.equal(review.links[0].elsewhere, candidate === second)
      await save(client, candidate, { id: current.id, links: ['link0'] })
    }
    const before = await loadStructuredProfile(first.id)
    const after = await loadStructuredProfile(second.id)
    assert.lengthOf(before.links!, 1)
    assert.notProperty(before.links![0], 'confirmed')
    assert.property(after.links![0], 'confirmed')
  })

  test('a renamed account replaces its old link', async ({ client, assert }) => {
    const candidate = await createUser()
    for (const login of ['mara-codes', 'mara-builds']) {
      github.state.account.login = login
      await throughGithub(client, candidate)
      const { current } = await propsOf(client, candidate)
      await save(client, candidate, { id: current.id, links: ['link0'] })
    }
    const { links } = await loadStructuredProfile(candidate.id)
    assert.deepEqual(
      links!.map((link) => link.url),
      [`${github.base}/mara-builds`]
    )
  })

  test('companies get the links with an application, without the number', async ({
    client,
    assert,
  }) => {
    const candidate = await createUser()
    github.state.account.blog = 'mara.example'
    await throughGithub(client, candidate)
    const { current } = await propsOf(client, candidate)
    await save(client, candidate, { id: current.id, links: ['link0', 'link1'] })

    const { company, owner } = await createCompany()
    const job = await createJob(company)
    await client
      .post(`${job.path}/apply`)
      .field('coverLetter', 'Hello')
      .file('cv', app.makePath('tests/fixtures/cv.pdf'))
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    const application = await Application.findByOrFail('job_id', job.id)
    const page = await client
      .get(`/employer/applications/${application.id}`)
      .withInertia()
      .loginAs(owner)
    page.assertStatus(200)
    const { links } = (page.inertiaProps as any).application.profile
    assert.deepEqual(links, [
      { url: `${github.base}/mara-codes`, confirmed: DateTime.utc().toFormat('yyyy-MM') },
      { url: 'https://mara.example/', confirmed: null },
    ])
    assert.notInclude(JSON.stringify(page.inertiaProps), String(github.state.account.id))
  })

  test('removing a link, only an own one', async ({ client, assert }) => {
    const [candidate, other] = [await createUser(), await createUser()]
    const link = await CandidateLink.create({ userId: candidate.id, url: 'https://a.example/' })
    const remove = (user: User) =>
      client.delete(`/profile/links/${link.id}`).withCsrfToken().loginAs(user).redirects(0)
    const refused = await remove(other)
    refused.assertStatus(404)
    const done = await remove(candidate)
    done.assertHeader('location', '/profile')
    assert.isNull(await CandidateLink.find(link.id))
  })

  test('throwing away leaves suggestions from the CV alone', async ({ client, assert }) => {
    const candidate = await createUser()
    await CvImport.create({ userId: candidate.id, source: 'cv', status: 'ready' })
    await throughGithub(client, candidate)
    const response = await client.delete(PAGE).withCsrfToken().loginAs(candidate).redirects(0)
    response.assertHeader('location', '/profile')
    const left = await CvImport.query().where('user_id', candidate.id)
    assert.deepEqual(
      left.map((row) => row.source),
      ['cv']
    )
  })

  test('a deleted account takes all of it along, also in the middle', async ({
    client,
    assert,
  }) => {
    const candidate = await createUser()
    await CandidateLink.create({ userId: candidate.id, url: 'https://a.example/' })
    await throughGithub(client, candidate)
    github.state.intercept = ({ path }) => {
      if (path === '/user') deleting = deleteAccount(candidate)
      return false
    }
    let deleting: Promise<unknown> | undefined
    await throughGithub(client, candidate)
    await deleting
    await drainJobs()
    assert.isNull(await rowOf(candidate))
    assert.isNull(await CandidateLink.findBy('user_id', candidate.id))
    assert.equal(github.state.tokens.size, 0)
  })

  test('old suggestions are forgotten', async ({ client, assert }) => {
    const candidate = await createUser()
    await throughGithub(client, candidate)
    await db
      .from('cv_imports')
      .where('user_id', candidate.id)
      .update({ updated_at: DateTime.now().minus({ days: 8 }).toJSDate() })
    await deleteOldCvImports()
    assert.isNull(await rowOf(candidate))
  })
})
