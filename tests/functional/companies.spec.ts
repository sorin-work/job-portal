import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import CompanyInvitation from '#models/company_invitation'
import CompanyMember from '#models/company_member'
import User from '#models/user'
import CompanyInvitationNotification from '#mails/company_invitation_notification'
import { addMember, createCompany, createUser } from '#tests/helpers'
import { DateTime } from 'luxon'

test.group('Company profile', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('an owner edits the profile', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await client
      .put('/employer/company')
      .form({ name: 'Renamed Ltd', website: 'https://renamed.test', about: 'We make things.' })
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)

    await company.refresh()
    assert.equal(company.name, 'Renamed Ltd')
    assert.equal(company.website, 'https://renamed.test')
  })

  test('a member sees the team but cannot edit', async ({ client, assert }) => {
    const { company } = await createCompany({ name: 'Keep Me' })
    const member = await addMember(company)

    const page = await client.get('/employer/company').withInertia().loginAs(member)
    page.assertInertiaPropsContains({ canManage: false })

    const response = await client
      .put('/employer/company')
      .form({ name: 'Taken Over' })
      .withCsrfToken()
      .loginAs(member)
    response.assertStatus(403)
    await company.refresh()
    assert.equal(company.name, 'Keep Me')
  })

  test('slugs stay unique', async ({ assert }) => {
    const first = await createCompany({ name: 'Same Name' })
    const second = await createCompany({ name: 'Same Name' })
    assert.equal(first.company.slug, 'same-name')
    assert.equal(second.company.slug, 'same-name-2')
  })
})

test.group('Invitations', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('an owner invites by email and the new person signs up through the link', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const { company, owner } = await createCompany()

    await client
      .post('/employer/company/invitations')
      .form({ email: 'New.Hire@example.com', role: 'recruiter' })
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)

    let token = ''
    mails.assertQueued(CompanyInvitationNotification, (sent) => {
      const html = sent.message.toJSON().message.html as string
      token = decodeURIComponent(html.match(/\/invitations\/([^"]+)"/)![1])
      return sent.message.hasTo('new.hire@example.com')
    })

    const page = await client.get(`/invitations/${token}`).withInertia()
    page.assertInertiaPropsContains({ email: 'new.hire@example.com', hasAccount: false })

    await client
      .post(`/invitations/${token}`)
      .form({
        fullName: 'New Hire',
        password: 'long-enough-password',
        passwordConfirmation: 'long-enough-password',
      })
      .withCsrfToken()
      .redirects(0)

    const user = await User.findByOrFail('email', 'new.hire@example.com')
    assert.equal(user.role, 'employer')
    assert.isNotNull(user.emailVerifiedAt)
    const member = await CompanyMember.findByOrFail('user_id', user.id)
    assert.equal(member.companyId, company.id)

    const used = await client.post(`/invitations/${token}`).withCsrfToken().redirects(0)
    used.assertHeader('location', '/')
  })

  test('members cannot invite', async ({ client }) => {
    mail.fake()
    const { company } = await createCompany()
    const member = await addMember(company)
    const response = await client
      .post('/employer/company/invitations')
      .form({ email: 'x@example.com', role: 'owner' })
      .withCsrfToken()
      .loginAs(member)
    response.assertStatus(403)
  })

  test('an existing employer must sign in as the invited address', async ({ client, assert }) => {
    const { company } = await createCompany()
    const invited = await createUser({ role: 'employer', email: 'solo@example.com' })
    const other = await createUser({ role: 'employer' })
    const { token, tokenHash } = CompanyInvitation.newToken()
    await CompanyInvitation.create({
      companyId: company.id,
      email: 'solo@example.com',
      role: 'recruiter',
      tokenHash,
      expiresAt: DateTime.now().plus({ days: 1 }),
    })

    await client.post(`/invitations/${token}`).withCsrfToken().loginAs(other).redirects(0)
    assert.isNull(await CompanyMember.findBy('user_id', other.id))

    await client.post(`/invitations/${token}`).withCsrfToken().loginAs(invited).redirects(0)
    const member = await CompanyMember.findByOrFail('user_id', invited.id)
    assert.equal(member.companyId, company.id)
  })

  test('one company cannot touch the invitations of another', async ({ client, assert }) => {
    const first = await createCompany()
    const second = await createCompany()
    const { tokenHash } = CompanyInvitation.newToken()
    const invitation = await CompanyInvitation.create({
      companyId: second.company.id,
      email: 'someone@example.com',
      role: 'recruiter',
      tokenHash,
      expiresAt: DateTime.now().plus({ days: 1 }),
    })

    const response = await client
      .delete(`/employer/company/invitations/${invitation.id}`)
      .withCsrfToken()
      .loginAs(first.owner)
    response.assertStatus(404)
    assert.isNotNull(await CompanyInvitation.find(invitation.id))
  })
})

test.group('Roles and leaving', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('an owner promotes a member, and the last owner cannot step down', async ({
    client,
    assert,
  }) => {
    const { company, membership } = await createCompany()
    const colleague = await addMember(company)
    const colleagueMembership = await CompanyMember.findByOrFail('user_id', colleague.id)
    const owner = await User.findOrFail(membership.userId)

    await client
      .put(`/employer/company/members/${membership.id}/role`)
      .form({ role: 'recruiter' })
      .withCsrfToken()
      .loginAs(owner)
    await membership.refresh()
    assert.equal(membership.role, 'owner')

    await client
      .put(`/employer/company/members/${colleagueMembership.id}/role`)
      .form({ role: 'owner' })
      .withCsrfToken()
      .loginAs(owner)
    await colleagueMembership.refresh()
    assert.equal(colleagueMembership.role, 'owner')
  })

  test('the only owner cannot leave members behind without an owner', async ({
    client,
    assert,
  }) => {
    const { company, owner, membership } = await createCompany()
    await addMember(company)
    await client.post('/employer/company/leave').withCsrfToken().loginAs(owner)
    assert.isNotNull(await CompanyMember.find(membership.id))
  })

  test('a member can leave', async ({ client, assert }) => {
    const { company } = await createCompany()
    const member = await addMember(company)
    await client.post('/employer/company/leave').withCsrfToken().loginAs(member)
    assert.isNull(await CompanyMember.findBy('user_id', member.id))
  })
})
