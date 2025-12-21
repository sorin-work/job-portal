import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import mail from '@adonisjs/mail/services/main'
import { createUser } from '#tests/helpers'
import VerifyEmailNotification from '#mails/verify_email_notification'
import { emailVerificationUrl } from '#services/links'

test.group('Registration', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('shows the form', async ({ client }) => {
    const response = await client.get('/register').withInertia()
    response.assertStatus(200)
    response.assertInertiaComponent('auth/register')
  })

  test('creates a candidate and signs them in', async ({ client, assert }) => {
    const response = await client
      .post('/register')
      .form({
        fullName: 'Ada Example',
        email: 'Ada@Example.com',
        password: 'long-enough-password',
        passwordConfirmation: 'long-enough-password',
        accountType: 'candidate',
      })
      .withCsrfToken()
      .redirects(0)

    response.assertStatus(302)
    const user = await User.findByOrFail('email', 'ada@example.com')
    assert.equal(user.role, 'candidate')
    assert.isNull(user.emailVerifiedAt)
  })

  test('refuses a taken email and a short password', async ({ client }) => {
    await createUser({ email: 'taken@example.com' })
    const response = await client
      .post('/register')
      .header('referer', '/register')
      .form({
        fullName: 'Someone',
        email: 'taken@example.com',
        password: 'short',
        passwordConfirmation: 'short',
        accountType: 'candidate',
      })
      .withCsrfToken()
      .redirects(0)

    response.assertStatus(302)
    response.assertFlashMessage('errors', {
      email: ['The email has already been taken'],
      password: ['The password field must have at least 10 characters'],
    })
  })

  test('cannot register as an admin', async ({ client, assert }) => {
    await client
      .post('/register')
      .form({
        fullName: 'Sneaky',
        email: 'sneaky@example.com',
        password: 'long-enough-password',
        passwordConfirmation: 'long-enough-password',
        accountType: 'admin',
      })
      .withCsrfToken()
      .redirects(0)

    assert.isNull(await User.findBy('email', 'sneaky@example.com'))
  })

  test('a post without the csrf token is refused', async ({ client, assert }) => {
    await client
      .post('/register')
      .form({
        fullName: 'No Token',
        email: 'nt@example.com',
        password: 'long-enough-password',
        passwordConfirmation: 'long-enough-password',
        accountType: 'candidate',
      })
      .redirects(0)

    assert.isNull(await User.findBy('email', 'nt@example.com'))
  })
})

test.group('Sign in', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('signs in with the right password', async ({ client }) => {
    await createUser({ email: 'ben@example.com', password: 'correct-horse' })
    const response = await client
      .post('/login')
      .form({ email: 'BEN@example.com', password: 'correct-horse' })
      .withCsrfToken()
      .redirects(0)

    response.assertStatus(302)
    response.assertHeader('location', '/')
  })

  test('says nothing about which part was wrong', async ({ client }) => {
    await createUser({ email: 'ben@example.com', password: 'correct-horse' })
    const response = await client
      .post('/login')
      .header('referer', '/login')
      .form({ email: 'ben@example.com', password: 'wrong' })
      .withCsrfToken()
      .redirects(0)

    response.assertStatus(302)
    response.assertHeader('location', '/login')
  })

  test('does not follow an absolute next url', async ({ client }) => {
    await createUser({ email: 'ben@example.com', password: 'correct-horse' })
    const response = await client
      .post('/login')
      .form({ email: 'ben@example.com', password: 'correct-horse', next: '//evil.example' })
      .withCsrfToken()
      .redirects(0)

    response.assertHeader('location', '/')
  })
})

test.group('Email verification', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('sign-up sends a confirmation link that verifies the address', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    await client
      .post('/register')
      .form({
        fullName: 'Cleo Example',
        email: 'cleo@example.com',
        password: 'long-enough-password',
        passwordConfirmation: 'long-enough-password',
        accountType: 'candidate',
      })
      .withCsrfToken()
      .redirects(0)

    const user = await User.findByOrFail('email', 'cleo@example.com')
    mails.assertQueued(VerifyEmailNotification)

    const url = new URL(emailVerificationUrl(user))
    const response = await client.get(url.pathname + url.search).redirects(0)
    response.assertStatus(302)
    await user.refresh()
    assert.isNotNull(user.emailVerifiedAt)
  })

  test('a link with a changed address or a broken signature does nothing', async ({
    client,
    assert,
  }) => {
    const user = await createUser({ verified: false })
    const url = new URL(emailVerificationUrl(user))
    url.searchParams.set('email', 'other@example.com')
    await client.get(url.pathname + url.search).redirects(0)
    await user.refresh()
    assert.isNull(user.emailVerifiedAt)
  })
})

test.group('Employer sign-up', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('creates the company with the employer as its owner', async ({ client, assert }) => {
    const response = await client
      .post('/register')
      .form({
        fullName: 'Eve Employer',
        email: 'eve@acme.test',
        password: 'long-enough-password',
        passwordConfirmation: 'long-enough-password',
        accountType: 'employer',
        companyName: 'Acme Tools',
      })
      .withCsrfToken()
      .redirects(0)

    response.assertHeader('location', '/employer')
    const user = await User.findByOrFail('email', 'eve@acme.test')
    await user.load('membership', (q) => q.preload('company'))
    assert.equal(user.membership.role, 'owner')
    assert.equal(user.membership.company.slug, 'acme-tools')
  })

  test('needs a company name', async ({ client, assert }) => {
    await client
      .post('/register')
      .form({
        fullName: 'Eve Employer',
        email: 'eve@acme.test',
        password: 'long-enough-password',
        passwordConfirmation: 'long-enough-password',
        accountType: 'employer',
      })
      .withCsrfToken()
      .redirects(0)

    assert.isNull(await User.findBy('email', 'eve@acme.test'))
  })

  test('candidates cannot open the employer area', async ({ client }) => {
    const candidate = await createUser({ role: 'candidate' })
    const response = await client.get('/employer').loginAs(candidate)
    response.assertStatus(403)
  })
})
