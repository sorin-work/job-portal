import { test } from '@japa/runner'
import { safeRedirectPath } from '#domain/redirects'

test.group('safeRedirectPath', () => {
  test('keeps local paths', ({ assert }) => {
    assert.equal(safeRedirectPath('/jobs?q=go'), '/jobs?q=go')
  })

  test('drops urls that leave the site', ({ assert }) => {
    for (const value of [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      'jobs',
      '',
      null,
      42,
    ]) {
      assert.equal(safeRedirectPath(value), '/')
    }
  })
})
