import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import hash from '@adonisjs/core/services/hash'
import { DateTime } from 'luxon'
import UserToken from '#models/user_token'
import PasswordResetNotification from '#mails/password_reset_notification'
import { createUser } from '#tests/helpers'

test.group('Password reset', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('sends a link for a known address and the same answer for an unknown one', async ({
    client,
  }) => {
    const { mails } = mail.fake()
    await createUser({ email: 'dana@example.com' })

    const known = await client
      .post('/forgot-password')
      .form({ email: 'dana@example.com' })
      .withCsrfToken()
      .redirects(0)
    const unknown = await client
      .post('/forgot-password')
      .form({ email: 'nobody@example.com' })
      .withCsrfToken()
      .redirects(0)

    known.assertHeader('location', '/login')
    unknown.assertHeader('location', '/login')
    mails.assertQueuedCount(1)
    mails.assertQueued(PasswordResetNotification, (message) => {
      return message.message.hasTo('dana@example.com')
    })
  })

  test('a token changes the password once', async ({ client, assert }) => {
    const user = await createUser()
    const token = await UserToken.issue(user, 'password_reset', 60)

    const page = await client.get(`/reset-password/${token}`).withInertia()
    page.assertInertiaComponent('auth/reset_password')

    await client
      .post('/reset-password')
      .form({ token, password: 'brand-new-password', passwordConfirmation: 'brand-new-password' })
      .withCsrfToken()
      .redirects(0)

    await user.refresh()
    assert.isTrue(await hash.verify(user.password, 'brand-new-password'))

    const again = await client
      .post('/reset-password')
      .form({ token, password: 'another-password', passwordConfirmation: 'another-password' })
      .withCsrfToken()
      .redirects(0)
    again.assertHeader('location', '/forgot-password')
    await user.refresh()
    assert.isTrue(await hash.verify(user.password, 'brand-new-password'))
  })

  test('an expired token is refused', async ({ client, assert }) => {
    const user = await createUser()
    const token = await UserToken.issue(user, 'password_reset', 60)
    await UserToken.query()
      .where('user_id', user.id)
      .update({ expires_at: DateTime.now().minus({ minutes: 1 }).toSQL() })

    const response = await client
      .post('/reset-password')
      .form({ token, password: 'brand-new-password', passwordConfirmation: 'brand-new-password' })
      .withCsrfToken()
      .redirects(0)

    response.assertHeader('location', '/forgot-password')
    await user.refresh()
    assert.isFalse(await hash.verify(user.password, 'brand-new-password'))
  })

  test('only the hash of a token is stored', async ({ assert }) => {
    const user = await createUser()
    const token = await UserToken.issue(user, 'password_reset', 60)
    const row = await UserToken.findByOrFail('user_id', user.id)
    assert.notEqual(row.tokenHash, token)
    assert.lengthOf(row.tokenHash, 64)
  })
})
