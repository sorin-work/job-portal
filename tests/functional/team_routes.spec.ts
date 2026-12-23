import { readFile, readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import router from '@adonisjs/core/services/router'
import testUtils from '@adonisjs/core/services/test_utils'
import { EMPLOYER_ROUTES } from '#domain/employer_routes'
import { addMember, createCompany } from '#tests/helpers'

type Route = { method: string; pattern: string; guards: string[] }

/** What the app really answers in the employer area. */
function employerRoutes(): Route[] {
  return Object.values(router.toJSON())
    .flat()
    .filter(({ pattern }) => /^\/employer(\/|$)/.test(pattern))
    .flatMap(({ pattern, methods, middleware }) =>
      methods
        .filter((method) => method !== 'HEAD')
        .map((method) => ({
          method,
          pattern,
          guards: [...middleware.all()].map((one) => String((one as { name?: string }).name)),
        }))
    )
}

async function sources(...folders: string[]) {
  const files = await Promise.all(
    folders.map(async (folder) => {
      const entries = await readdir(app.makePath(folder), { recursive: true, withFileTypes: true })
      return entries
        .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
        .map((entry) => join(entry.parentPath, entry.name))
    })
  )
  return Promise.all(
    files.flat().map(async (path) => ({
      path: relative(app.makePath(), path),
      text: await readFile(path, 'utf8'),
    }))
  )
}

test.group('Every employer route has a right', () => {
  test('a new route needs a line in app/domain/employer_routes.ts', ({ assert }) => {
    const routes = employerRoutes()
    assert.isAbove(routes.length, 100)
    assert.deepEqual(
      routes.map(({ method, pattern }) => `${method} ${pattern}`).sort(),
      Object.keys(EMPLOYER_ROUTES).sort()
    )
  })

  test('and all of them go through the middleware that asks for it', ({ assert }) => {
    for (const { method, pattern, guards } of employerRoutes()) {
      const auth = guards.indexOf('auth')
      const employer = guards.indexOf('employer')
      assert.isTrue(auth >= 0 && employer > auth, `${method} ${pattern}: ${guards.join(', ')}`)
    }
  })
})

test.group('A route without a right', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('is shut for owners as well', async ({ client, cleanup }) => {
    const { owner, company } = await createCompany()
    const right = EMPLOYER_ROUTES['GET /employer/jobs']
    cleanup(() => {
      EMPLOYER_ROUTES['GET /employer/jobs'] = right
    })
    delete EMPLOYER_ROUTES['GET /employer/jobs']
    const refused = await client.get('/employer/jobs').loginAs(owner)
    refused.assertStatus(403)

    EMPLOYER_ROUTES['GET /employer/jobs'] = right
    const open = await client.get('/employer/jobs').loginAs(await addMember(company))
    open.assertStatus(200)
  })
})

/**
 * Reads the code, because a page that compares role names again would work and
 * no other test would notice.
 */
test.group('Roles in the code', () => {
  test('only app/domain/team_rights.ts knows what a role may do', async ({ assert }) => {
    const roles = 'owner|recruiter|hiring_manager|interviewer|member'
    const asking = [
      /isOwner/,
      new RegExp(`\\brole\\)?\\s*[!=]==?\\s*['"](${roles})['"]`),
      new RegExp(`['"](${roles})['"]\\s*[!=]==?`),
      new RegExp(`['"][\\w.]*role['"],\\s*['"](${roles})['"]`),
      new RegExp(`case ['"](owner|recruiter|hiring_manager)['"]`),
      new RegExp(`\\[[^\\]]*['"](owner|recruiter|hiring_manager)['"][^\\]]*\\]\\.includes`),
    ]
    // The two sides of an interview with a language model, not somebody's role.
    const conversations = ['app/services/interview_service.ts']
    const found: string[] = []
    for (const { path, text } of await sources('app', 'inertia', 'start', 'config')) {
      if (path === 'app/domain/team_rights.ts') continue
      for (const [index, line] of text.split('\n').entries()) {
        if (conversations.includes(path) && /role === 'interviewer'/.test(line)) continue
        if (asking.some((pattern) => pattern.test(line))) found.push(`${path}:${index + 1} ${line}`)
      }
    }
    assert.deepEqual(found, [], 'ask for a right with membership.may() or useMay() instead')
  })

  /**
   * A query that starts from the company shows a hiring manager everything.
   * Files listed here look up things only owners and recruiters reach, or narrow
   * the query themselves; each was read with that question.
   */
  test('employer controllers find adverts and applicants through team_scope', async ({
    assert,
  }) => {
    const read = [
      // The team, the texts of offers and what only owners open.
      'chat_controller.ts',
      'company_controller.ts',
      'integrations_controller.ts',
      'invitations_controller.ts',
      'members_controller.ts',
      'offer_templates_controller.ts',
      'webhooks_controller.ts',
      // Templates only; the offer is found through findForCompany.
      'offers_controller.ts',
      // Needs projects.manage, which only those have who see the whole company.
      'projects_controller.ts',
      // With onlyAdverts and onlyApplicants around it.
      'engagements_controller.ts',
      'jobs_controller.ts',
    ].map((name) => `app/controllers/employer/${name}`)
    const files = await sources('app/controllers/employer')
    const past = files.filter(
      ({ path, text }) =>
        !read.includes(path) &&
        /['"](\w+\.)?company_id['"]|company_id:|\b(Job|Application)\.(query|find)/.test(
          // This one starts from an advert that findAdvert found.
          text.replaceAll(/Application\.query\(\)\s*\.where\('job_id', job\.id\)/g, '')
        )
    )
    assert.deepEqual(
      past.map(({ path }) => path),
      []
    )
  })
})
