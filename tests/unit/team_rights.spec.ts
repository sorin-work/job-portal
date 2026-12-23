import { test } from '@japa/runner'
import { EMPLOYER_ROUTES, rightForRoute } from '#domain/employer_routes'
import {
  COMPANY_WIDE_RIGHTS,
  MAIL_RIGHTS,
  ROLE_LABELS,
  ROLE_REACH,
  ROLE_TEXT,
  TEAM_RIGHTS,
  TEAM_ROLES,
  roleMay,
  type TeamRight,
  type TeamRole,
} from '#domain/team_rights'

/** Every right for every role, written out a second time on purpose. */
const EXPECTED: Record<TeamRight, [owner: 1 | 0, recruiter: 1 | 0, manager: 1 | 0, talks: 1 | 0]> =
  {
    'area.open': [1, 1, 1, 1],
    'team.view': [1, 1, 1, 0],
    'team.manage': [1, 0, 0, 0],
    'company.update': [1, 0, 0, 0],
    'adverts.view': [1, 1, 1, 0],
    'adverts.create': [1, 1, 0, 0],
    'adverts.edit': [1, 1, 1, 0],
    'adverts.embed': [1, 1, 0, 0],
    'adverts.assign': [1, 1, 0, 0],
    'applicants.view': [1, 1, 1, 1],
    'applicants.whole': [1, 1, 1, 0],
    'applicants.comment': [1, 1, 1, 1],
    'applicants.decide': [1, 1, 1, 0],
    'applicants.assign': [1, 1, 1, 0],
    'offers.draft': [1, 1, 1, 0],
    'offers.send': [1, 0, 0, 0],
    'offers.templates': [1, 0, 0, 0],
    'pool.use': [1, 1, 1, 0],
    'projects.manage': [1, 1, 0, 0],
    'work.view': [1, 1, 1, 0],
    'work.approve': [1, 1, 1, 0],
    'work.manage': [1, 1, 0, 0],
    'invoices.issue': [1, 1, 0, 0],
    'invoices.manage': [1, 0, 0, 0],
    'rewards.manage': [1, 1, 0, 0],
    'reports.view': [1, 1, 1, 0],
    'plan.manage': [1, 0, 0, 0],
    'usage.manage': [1, 0, 0, 0],
    'ai_record.export': [1, 0, 0, 0],
    'integrations.manage': [1, 0, 0, 0],
  }

test.group('Rights of the roles', () => {
  test('{right}')
    .with(TEAM_RIGHTS.map((right) => ({ right })))
    .run(({ assert }, { right }) => {
      const roles: TeamRole[] = ['owner', 'recruiter', 'hiring_manager', 'interviewer']
      assert.deepEqual(
        roles.map((role) => (roleMay(role, right) ? 1 : 0)),
        EXPECTED[right]
      )
    })

  test('an unknown role or right may do nothing', ({ assert }) => {
    assert.isFalse(roleMay('member' as TeamRole, 'area.open'))
    assert.isFalse(roleMay('toString' as TeamRole, 'area.open'))
    assert.isFalse(roleMay('owner', 'team.delete' as TeamRight))
    assert.isFalse(roleMay('owner', 'toString' as TeamRight))
    assert.isFalse(roleMay('owner', undefined as unknown as TeamRight))
  })

  test('who sees a part of the company has no right over all of it', ({ assert }) => {
    for (const role of TEAM_ROLES.filter((name) => ROLE_REACH[name] !== 'company')) {
      assert.deepEqual(
        COMPANY_WIDE_RIGHTS.filter((right) => roleMay(role, right)),
        [],
        role
      )
    }
  })

  test('owners may do everything, and nobody more than they', ({ assert }) => {
    assert.isTrue(TEAM_RIGHTS.every((right) => roleMay('owner', right)))
    assert.equal(ROLE_REACH.owner, 'company')
  })

  test('every role is explained to whoever gives it', ({ assert }) => {
    for (const role of TEAM_ROLES) assert.isTrue(!!ROLE_LABELS[role] && !!ROLE_TEXT[role])
  })
})

test.group('Rights of the routes', () => {
  test('HEAD needs what GET needs, and a route without a line needs what nobody has', ({
    assert,
  }) => {
    assert.equal(rightForRoute('GET', '/employer/jobs'), 'adverts.view')
    assert.equal(rightForRoute('HEAD', '/employer/jobs'), 'adverts.view')
    assert.isNull(rightForRoute('PATCH', '/employer/jobs'))
    assert.isNull(rightForRoute('GET', '/employer/new-page'))
    assert.isNull(rightForRoute('GET', 'constructor'))
  })

  test('routes and emails name rights that exist', ({ assert }) => {
    for (const right of [...Object.values(EMPLOYER_ROUTES), ...Object.values(MAIL_RIGHTS)]) {
      assert.include(TEAM_RIGHTS, right)
    }
  })
})
