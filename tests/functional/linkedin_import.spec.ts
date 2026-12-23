import { readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import app from '@adonisjs/core/services/app'
import type { ApiClient } from '@japa/api-client'
import db from '@adonisjs/lucid/services/db'
import CandidateProfile from '#models/candidate_profile'
import CvImport from '#models/cv_import'
import User from '#models/user'
import { addExperience, addSkill, loadStructuredProfile } from '#services/profile_service'
import { LINKEDIN_MAX_BYTES } from '#services/linkedin_import_service'
import { makeZip } from '#tests/make_zip'
import { createCompany, createUser, drainJobs, fakeLlm } from '#tests/helpers'

const PAGE = '/profile/linkedin'
const EXPORT = () => readFile(app.makePath('tests/fixtures/linkedin/export.zip'))

test.group('Suggestions from LinkedIn', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const upload = (client: ApiClient, candidate: User, zip: Buffer) =>
    client
      .post(PAGE)
      .file('archive', zip, { filename: 'Basic_LinkedInDataExport.zip' })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)

  async function propsOf(client: ApiClient, candidate: User) {
    const page = await client.get(PAGE).withInertia().loginAs(candidate)
    page.assertInertiaComponent('candidate/linkedin_import')
    return page.inertiaProps as any
  }

  test('suggests what is in the file and saves what was ticked', async ({ client, assert }) => {
    const llm = fakeLlm()
    const candidate = await createUser()
    const before = await readdir(tmpdir())
    const response = await upload(client, candidate, await EXPORT())
    response.assertHeader('location', PAGE)

    const { current, review } = await propsOf(client, candidate)
    assert.deepEqual(
      review.basics.map((item: any) => [item.field, item.value]),
      [
        ['headline', 'Platform engineer, remote'],
        ['location', 'Leeds, England, United Kingdom'],
        ['summary', 'I keep "boring" systems running.\n\nBefore that: databases.'],
      ]
    )
    assert.deepEqual(
      review.experiences.map(({ values, notes, ticked }: any) => [
        values.title,
        values.startMonth,
        values.endMonth,
        notes,
        ticked,
      ]),
      [
        ['Senior Platform Engineer', '2021-03', null, [], true],
        ['Platform Engineer', '2018-06', '2021-02', [], true],
        ['Systems Administrator', '2015-01', '2017-12', ['only_years'], true],
      ]
    )
    assert.lengthOf(review.skills, 3)
    assert.deepEqual(review.remarks, [])

    // Nothing of other people, no birth date, no file and no model.
    const row = await CvImport.findByOrFail('user_id', candidate.id)
    for (const secret of ['Somebody', 'private message', 'Other Ltd', '1991', 'Test Street']) {
      assert.notInclude(JSON.stringify(row.suggestions), secret)
    }
    const after = await readdir(tmpdir())
    const added = after.filter((name) => !before.includes(name) && /^[a-z0-9]{24}$/.test(name))
    assert.deepEqual(added, [])
    await drainJobs()
    assert.lengthOf(llm.calls, 0)

    const [job] = review.experiences
    const saved = await client
      .put(PAGE)
      .json({
        id: current.id,
        basics: { headline: 'Platform engineer' },
        skills: [],
        experiences: [{ key: job.key, values: job.values }],
        educations: [{ key: 'study0', values: review.educations[0].values }],
      })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    saved.assertHeader('location', '/profile')
    const profile = await loadStructuredProfile(candidate.id)
    assert.lengthOf(profile.skills, 0)
    assert.lengthOf(profile.experiences, 1)
    assert.include(profile.experiences[0], {
      company: 'Copperfield Payments',
      source: 'linkedin',
      description: 'Kubernetes, on call\nand a migration, finished.',
    })
    assert.include(profile.educations[0], { school: 'University of York', source: 'linkedin' })
    const { headline } = await CandidateProfile.findOrFail(candidate.id)
    assert.equal(headline, 'Platform engineer')
    assert.isNull(await CvImport.findBy('user_id', candidate.id))
  })

  test('what the profile has already is not suggested again', async ({ client, assert }) => {
    const candidate = await createUser()
    await addSkill(candidate.id, { name: 'Postgresql', level: 4 })
    await addExperience(candidate.id, {
      title: 'Platform Engineer',
      company: 'Copperfield Payments Ltd',
      location: 'Leeds',
      startMonth: '2018-06',
      endMonth: '2021-02',
    })
    await upload(client, candidate, await EXPORT())
    const { review } = await propsOf(client, candidate)
    assert.deepEqual(review.known, ['Postgresql', 'Platform Engineer at Copperfield Payments Ltd'])
  })

  test('no more ticks than the profile has room for', async ({ client, assert }) => {
    const candidate = await createUser()
    for (let index = 0; index < 5; index++) await addSkill(candidate.id, { name: `Own ${index}` })
    const names = Array.from({ length: 60 }, (_, index) => `Skill ${index}`)
    const zip = makeZip([{ name: 'Skills.csv', data: ['Name', ...names].join('\n') }])
    await upload(client, candidate, zip)
    const { review } = await propsOf(client, candidate)
    assert.lengthOf(review.skills, 60)
    assert.lengthOf(
      review.skills.filter((item: any) => item.ticked),
      45
    )
    assert.lengthOf(review.remarks, 3)
  })

  test('says what is wrong with {0}, and keeps the suggestions from before')
    .with([
      ['another file', Buffer.from('%PDF-1.7 hello hello hello'), 'not a ZIP file'],
      ['a password', makeZip([{ name: 'Skills.csv', data: 'x', flags: 1 }]), 'has a password'],
      [
        'a bomb',
        makeZip([{ name: 'Skills.csv', data: Buffer.alloc(30 * 1024 * 1024), size: 9 }]),
        'far more than a profile',
      ],
      ['another archive', makeZip([{ name: 'a.txt', data: 'a' }]), 'None of Profile.csv'],
      ['an empty file', Buffer.alloc(0), 'Choose the ZIP file'],
      [
        'an export in another language',
        makeZip([{ name: 'Positions.csv', data: 'Firma,Titel\nA,B' }]),
        'other columns than we know',
      ],
      ['too much', Buffer.alloc(LINKEDIN_MAX_BYTES + 1), 'larger than 15 MB'],
      ['far too much', Buffer.alloc(22 * 1024 * 1024), 'larger than 15 MB'],
    ] as Array<[string, Buffer, string]>)
    .run(async ({ client, assert }, [, zip, message]) => {
      const candidate = await createUser()
      await upload(client, candidate, await EXPORT())
      const response = await upload(client, candidate, zip)
      response.assertStatus(302)
      assert.include(JSON.stringify(response.flashMessages()), message)
      const { review } = await propsOf(client, candidate)
      assert.lengthOf(review.skills, 3)
    })

  test('for candidates, and with a token', async ({ client, assert }) => {
    const { owner } = await createCompany()
    const refused = await upload(client, owner, await EXPORT())
    refused.assertStatus(403)
    const candidate = await createUser()
    await client
      .post(PAGE)
      .file('archive', await EXPORT())
      .loginAs(candidate)
      .redirects(0)
    assert.isNull(await CvImport.findBy('user_id', candidate.id))
  })

  test('nobody saves the suggestions of somebody else', async ({ client, assert }) => {
    const [candidate, other] = [await createUser(), await createUser()]
    await upload(client, candidate, await EXPORT())
    const row = await CvImport.findByOrFail('user_id', candidate.id)
    const response = await client
      .put(PAGE)
      .json({ id: row.id, basics: {}, skills: [], experiences: [], educations: [] })
      .withCsrfToken()
      .loginAs(other)
      .redirects(0)
    assert.include(response.flashMessage('error'), 'saved or removed already')
    assert.isNotNull(await CvImport.find(row.id))
    await db.from('users').where('id', candidate.id).delete()
    assert.isNull(await CvImport.find(row.id))
  })
})
