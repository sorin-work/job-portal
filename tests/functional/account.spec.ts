import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import hash from '@adonisjs/core/services/hash'
import { createUser } from '#tests/helpers'

test.group('Account settings', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('changing the password needs the current one', async ({ client, assert }) => {
    const user = await createUser({ password: 'old-password-1' })

    await client
      .post('/account/password')
      .form({
        currentPassword: 'not-it',
        password: 'new-password-1',
        passwordConfirmation: 'new-password-1',
      })
      .withCsrfToken()
      .loginAs(user)
    await user.refresh()
    assert.isTrue(await hash.verify(user.password, 'old-password-1'))

    await client
      .post('/account/password')
      .form({
        currentPassword: 'old-password-1',
        password: 'new-password-1',
        passwordConfirmation: 'new-password-1',
      })
      .withCsrfToken()
      .loginAs(user)
    await user.refresh()
    assert.isTrue(await hash.verify(user.password, 'new-password-1'))
  })
})
