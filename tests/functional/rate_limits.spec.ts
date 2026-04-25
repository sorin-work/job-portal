import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { createUser } from '#tests/helpers'

test.group('Rate limits', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('sign-in is blocked after ten wrong passwords for one address', async ({
    client,
    assert,
  }) => {
    const email = `limited-${Date.now()}@example.com`
    await createUser({ email, password: 'the-right-password' })

    for (let i = 0; i < 10; i++) {
      await client.post('/login').form({ email, password: 'wrong' }).withCsrfToken().redirects(0)
    }

    // Even the right password is refused while blocked.
    const blocked = await client
      .post('/login')
      .form({ email, password: 'the-right-password' })
      .withCsrfToken()
      .redirects(0)
    blocked.assertStatus(429)
    assert.include(blocked.text(), 'Too many sign-in attempts')
  })

  test('an inertia request gets the message back on the form', async ({ client }) => {
    const email = `limited-inertia-${Date.now()}@example.com`
    for (let i = 0; i < 10; i++) {
      await client.post('/login').form({ email, password: 'x' }).withCsrfToken().redirects(0)
    }
    const response = await client
      .post('/login')
      .header('x-inertia', 'true')
      .header('referer', '/login')
      .form({ email, password: 'x' })
      .withCsrfToken()
      .redirects(0)
    response.assertStatus(302)
    response.assertFlashMessage(
      'error',
      'Too many sign-in attempts. Wait 15 minutes and try again.'
    )
  })
})
