import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import app from '@adonisjs/core/services/app'
import CandidateProfile from '#models/candidate_profile'
import { cvExists } from '#services/cv_storage'
import { cvUrl } from '#services/cv_links'
import { createUser } from '#tests/helpers'

const fixture = (name: string) => app.makePath('tests/fixtures', name)

test.group('CV on the profile', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('uploads a pdf and keeps it outside the public folder', async ({ client, assert }) => {
    const candidate = await createUser()
    await client
      .post('/profile/cv')
      .file('cv', fixture('cv.pdf'), { filename: 'Ana Pop CV.pdf' })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)

    const profile = await CandidateProfile.findOrFail(candidate.id)
    assert.match(profile.cvPath!, /^cvs\/[0-9a-f-]{36}\.pdf$/)
    assert.equal(profile.cvName, 'Ana Pop CV.pdf')
    assert.isTrue(await cvExists(profile.cvPath!))
  })

  test('refuses a renamed file and other extensions', async ({ client, assert }) => {
    const candidate = await createUser()
    await client
      .post('/profile/cv')
      .file('cv', fixture('fake.pdf'))
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    await client
      .post('/profile/cv')
      .file('cv', fixture('notes.txt'))
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)

    const profile = await CandidateProfile.find(candidate.id)
    assert.isNull(profile?.cvPath ?? null)
  })

  test('the signed link downloads the file for its owner only', async ({ client, assert }) => {
    const candidate = await createUser()
    const stranger = await createUser()
    await client
      .post('/profile/cv')
      .file('cv', fixture('cv.pdf'))
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)

    const url = cvUrl('profile', candidate.id)
    const own = await client.get(url).loginAs(candidate)
    own.assertStatus(200)
    own.assertHeader('content-type', 'application/pdf')
    own.assertHeader('cache-control', 'private, no-store')
    assert.match(own.header('content-disposition') ?? '', /^attachment;/)

    const other = await client.get(url).loginAs(stranger)
    other.assertStatus(404)
    const anonymous = await client.get(url)
    anonymous.assertStatus(404)
  })

  test('an unsigned or tampered link does not work', async ({ client }) => {
    const candidate = await createUser()
    await client
      .post('/profile/cv')
      .file('cv', fixture('cv.pdf'))
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)

    const unsigned = await client.get(`/files/cv/profile/${candidate.id}`).loginAs(candidate)
    unsigned.assertStatus(404)
    const tampered = await client
      .get(cvUrl('profile', candidate.id).replace(/signature=[^&]+/, 'signature=abc'))
      .loginAs(candidate)
    tampered.assertStatus(404)
  })

  test('removing the cv deletes the file', async ({ client, assert }) => {
    const candidate = await createUser()
    await client
      .post('/profile/cv')
      .file('cv', fixture('cv.pdf'))
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    const before = await CandidateProfile.findOrFail(candidate.id)
    const key = before.cvPath!

    await client.delete('/profile/cv').withCsrfToken().loginAs(candidate).redirects(0)
    assert.isFalse(await cvExists(key))
  })
})
