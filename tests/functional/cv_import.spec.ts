import { copyFile, mkdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import app from '@adonisjs/core/services/app'
import type { ApiClient } from '@japa/api-client'
import CandidateProfile from '#models/candidate_profile'
import CvImport from '#models/cv_import'
import User from '#models/user'
import { storageRoot } from '#services/cv_storage'
import { CvUnreadable, readCvText } from '#services/cv_text'
import { cvImportsSettled, deleteOldCvImports, startCvImport } from '#services/cv_import_service'
import { LlmFailed } from '#services/llm/index'
import { addExperience, addSkill, loadStructuredProfile } from '#services/profile_service'
import { deleteAccount } from '#services/account_deletion'
import { askFake } from '#services/llm/fake'
import { demoCandidates, demoCvPdf } from '#database/demo/demo_data'
import { demoCvLines } from '#database/demo/cv_data'
import { readAnswer } from '#domain/cv_answer'
import { switchOn } from '#services/talent_service'
import { createCompany, createJob, createUser, fakeLlm } from '#tests/helpers'

const PAGE = '/profile/cv-import'

/** Puts a fixture into the storage, as an upload would. */
async function stored(name: string) {
  const key = `cvs/${randomUUID()}.pdf`
  await mkdir(join(storageRoot(), 'cvs'), { recursive: true })
  await copyFile(app.makePath('tests/fixtures/cvs', name), join(storageRoot(), key))
  return key
}

async function candidateWithCv(name = 'one_column.pdf') {
  const candidate = await createUser()
  await CandidateProfile.create({
    userId: candidate.id,
    cvPath: await stored(name),
    cvName: name,
    cvSize: 1,
  })
  return candidate
}

const ANSWER = {
  headline: 'Senior Platform Engineer',
  location: 'Leeds, United Kingdom',
  summary: null,
  skills: [{ name: 'Kubernetes', level: null, years: 5 }, { name: 'Go' }, { name: 'Rust' }],
  experience: [
    {
      title: 'Senior Platform Engineer',
      company: 'Copperfield Payments',
      start: '03/2021',
      end: 'present',
    },
    {
      title: 'Systems Administrator',
      company: 'Halden Council',
      start: '2015',
      end: '2017',
    },
  ],
  education: [
    { school: 'University of York', degree: 'BSc', field: 'Computer Science', end: '2015' },
  ],
}

async function start(client: ApiClient, candidate: User) {
  const response = await client.post(PAGE).withCsrfToken().loginAs(candidate).redirects(0)
  await cvImportsSettled()
  return response
}

const open = (client: ApiClient, candidate: User) =>
  client.get(PAGE).withInertia().loginAs(candidate).redirects(0)

async function propsOf(client: ApiClient, candidate: User) {
  const page = await open(client, candidate)
  return page.inertiaProps as any
}

/** How the import of a candidate stands, null without one. */
async function statusOf(candidate: User) {
  const row = await CvImport.findBy('user_id', candidate.id)
  return row?.status ?? null
}

async function skillsOf(candidate: User) {
  const { skills } = await loadStructuredProfile(candidate.id)
  return skills.map((skill) => skill.name)
}

async function headlineOf(candidate: User) {
  const profile = await CandidateProfile.findOrFail(candidate.id)
  return profile.headline
}

const save = (client: ApiClient, candidate: User, body: object) =>
  client
    .put(PAGE)
    .json({ basics: {}, skills: [], experiences: [], educations: [], ...body })
    .withCsrfToken()
    .loginAs(candidate)
    .redirects(0)

test.group('Text from a PDF', () => {
  test('one column, with the dates next to the jobs', async ({ assert }) => {
    const { text, cut } = await readCvText(await stored('one_column.pdf'))
    assert.isFalse(cut)
    assert.include(text, 'Senior Platform Engineer, Copperfield Payments  03/2021 – present')
    // A ligature in the file.
    assert.include(text, 'Profile\nPlatform engineer with nine years')
    assert.notInclude(text, '1991')
    assert.notInclude(text, 'British')
  })

  test('two columns and umlauts', async ({ assert }) => {
    const { text } = await readCvText(await stored('two_columns.pdf'))
    assert.include(text, 'Spring Boot\nAngular\nQualitätssicherung')
    assert.include(text, 'Rheinländische Versicherung AG, Köln\nseit März 2019')
    assert.include(text, 'Grünwald & Söhne GmbH, Düsseldorf')
    for (const word of ['1988', 'ledig', 'deutsch\n']) assert.notInclude(text, word)
  })

  test('other scripts', async ({ assert }) => {
    const { text } = await readCvText(await stored('scripts.pdf'))
    assert.include(text, 'Інженерка з даних, Карпатські Дані')
    assert.include(text, 'Εταιρεία Αιγαίο, Θεσσαλονίκη')
    assert.include(text, 'Politechnika Łódzka')
  })

  test('says why a file cannot be read: {0}, {1}')
    .with([
      ['scan.pdf', 'no_text'],
      ['password.pdf', 'encrypted'],
      ['../cv.pdf', 'broken'],
      ['../notes.txt', 'broken'],
      ['unpacks_to_gigabytes.pdf', 'too_big'],
    ])
    .run(async ({ assert }, [name, reason]) => {
      const key = await stored(name)
      const error = await readCvText(key).then(
        () => null,
        (problem) => problem
      )
      assert.instanceOf(error, CvUnreadable)
      assert.equal(error.reason, reason)
    })
})

test.group('Filling in the profile from the CV', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('reads the CV, suggests, and saves only what was ticked', async ({ client, assert }) => {
    const llm = fakeLlm().answer('cv_import', ANSWER)
    const candidate = await candidateWithCv()

    const started = await start(client, candidate)
    started.assertHeader('location', PAGE)
    assert.lengthOf(llm.calls, 1)
    assert.include(llm.calls[0].messages[0].content, '<untrusted label="CV">')
    assert.include(llm.calls[0].messages[0].content, 'Copperfield Payments')
    assert.notInclude(llm.calls[0].prompt, '14 June 1991')

    // Nothing is on the profile yet.
    const before = await loadStructuredProfile(candidate.id)
    assert.lengthOf([...before.skills, ...before.experiences, ...before.educations], 0)
    assert.isNull(await headlineOf(candidate))

    const page = await open(client, candidate)
    page.assertInertiaComponent('candidate/cv_import')
    const { current, review } = page.inertiaProps as any
    assert.equal(current.status, 'ready')
    assert.deepEqual(
      review.skills.map((item: any) => item.values.name),
      ['Kubernetes', 'Go']
    )
    assert.equal(review.invented, 1)

    const [kubernetes] = review.skills
    const [job] = review.experiences
    const saved = await save(client, candidate, {
      id: current.id,
      basics: { headline: 'Platform engineer' },
      skills: [{ key: kubernetes.key, values: { ...kubernetes.values, level: 4 } }],
      experiences: [{ key: job.key, values: { ...job.values, location: 'Leeds' } }],
    })
    saved.assertHeader('location', '/profile')

    const profile = await loadStructuredProfile(candidate.id)
    assert.lengthOf(profile.skills, 1)
    assert.include(profile.skills[0], { name: 'Kubernetes', level: 4, years: 5, source: 'cv' })
    assert.lengthOf(profile.experiences, 1)
    assert.include(profile.experiences[0], {
      company: 'Copperfield Payments',
      location: 'Leeds',
      startMonth: '2021-03',
      endMonth: null,
      source: 'cv',
    })
    assert.lengthOf(profile.educations, 0)
    const basics = await CandidateProfile.findOrFail(candidate.id)
    assert.equal(basics.headline, 'Platform engineer')
    assert.isNull(basics.location)
    assert.isNull(await statusOf(candidate))
  })

  test('the talent pool is searched by what was taken over', async ({ client, assert }) => {
    fakeLlm().answer('cv_import', ANSWER)
    const { company, owner } = await createCompany()
    await createJob(company)
    const candidate = await candidateWithCv()
    await addSkill(candidate.id, { name: 'Go' })
    await switchOn(candidate)
    const found = async () => {
      const page = await client.get('/employer/talent?q=platform').withInertia().loginAs(owner)
      return (page.inertiaProps as any).meta.total
    }

    await start(client, candidate)
    const { current } = await propsOf(client, candidate)
    assert.equal(await found(), 0)
    await save(client, candidate, { id: current.id, basics: { headline: 'Platform engineer' } })
    assert.equal(await found(), 1)
  })

  test('saving twice adds nothing twice, and neither does a second reading', async ({
    client,
    assert,
  }) => {
    fakeLlm().answer('cv_import', ANSWER, ANSWER)
    const candidate = await candidateWithCv()
    const everything = async () => {
      const { current, review } = await propsOf(client, candidate)
      const pick = (items: any[]) =>
        items.map(({ key, values, current: entry }) => ({ key, values, replaces: entry?.id }))
      return {
        review,
        body: {
          id: current.id,
          basics: Object.fromEntries(review.basics.map((item: any) => [item.field, item.value])),
          skills: pick(review.skills),
          experiences: pick(review.experiences),
          educations: pick(review.educations),
        },
      }
    }

    await start(client, candidate)
    const { body } = await everything()
    await save(client, candidate, body)
    const again = await save(client, candidate, body)
    again.assertFlashMessage('error', 'These suggestions were saved or removed already.')
    const once = await loadStructuredProfile(candidate.id)
    assert.lengthOf(once.skills, 2)
    assert.lengthOf(once.experiences, 2)
    assert.lengthOf(once.educations, 1)

    await start(client, candidate)
    const second = await everything()
    for (const list of ['basics', 'skills', 'experiences', 'educations']) {
      assert.lengthOf(second.review[list], 0)
    }
    assert.lengthOf(second.review.known, 5)
  })

  test('changes an entry only when asked to', async ({ client, assert }) => {
    fakeLlm().answer('cv_import', ANSWER)
    const candidate = await candidateWithCv()
    const skill = await addSkill(candidate.id, { name: 'Kubernetes', years: 2 })
    await addExperience(candidate.id, {
      title: 'Administrator',
      company: 'Halden Council',
      startMonth: '2015-04',
      endMonth: '2017-08',
    })
    await start(client, candidate)
    const { current, review } = await propsOf(client, candidate)
    const item = review.skills.find((entry: any) => entry.values.name === 'Kubernetes')
    assert.equal(item.current.id, skill.id)
    assert.isFalse(item.ticked)

    await save(client, candidate, {
      id: current.id,
      skills: [{ key: item.key, replaces: skill.id, values: item.values }],
    })
    const profile = await loadStructuredProfile(candidate.id)
    assert.lengthOf(profile.skills, 1)
    assert.include(profile.skills[0], { id: skill.id, years: 5 })
    assert.include(profile.experiences[0], { title: 'Administrator', source: 'manual' })
  })

  test('saves all or nothing, and says what is wrong', async ({ client, assert }) => {
    fakeLlm().answer('cv_import', ANSWER)
    const candidate = await candidateWithCv()
    const stranger = await createUser()
    const theirs = await addSkill(stranger.id, { name: 'Go' })
    await start(client, candidate)
    const row = await CvImport.findByOrFail('user_id', candidate.id)

    const job = { title: 'Engineer', company: 'Copperfield Payments' }
    const response = await save(client, candidate, {
      id: row.id,
      skills: [
        { key: 'skill0', values: { name: 'Kubernetes' } },
        { key: 'skill1', values: { name: 'kubernetes' } },
        { key: 'skill2', replaces: theirs.id, values: { name: 'Hacked' } },
      ],
      experiences: [
        { key: 'job0', values: { ...job, startMonth: '2021-03', endMonth: '2020-01' } },
        { key: 'job1', values: job },
      ],
    })
    response.assertHeader('location', PAGE)
    const errors = response.flashMessage('errorsBag') as Record<string, unknown>
    assert.sameMembers(Object.keys(errors), [
      'skill1.name',
      'skill2',
      'job0.endMonth',
      'job1.startMonth',
    ])
    const profile = await loadStructuredProfile(candidate.id)
    assert.lengthOf([...profile.skills, ...profile.experiences], 0)
    assert.deepEqual(await skillsOf(stranger), ['Go'])
    // The suggestions are still there for the next try.
    assert.isNotNull(await CvImport.find(row.id))
  })

  test("nobody can save another candidate's suggestions", async ({ client, assert }) => {
    fakeLlm().answer('cv_import', ANSWER)
    const candidate = await candidateWithCv()
    await start(client, candidate)
    const row = await CvImport.findByOrFail('user_id', candidate.id)
    const stranger = await createUser()

    const response = await save(client, stranger, { id: row.id, basics: { headline: 'Mine' } })
    response.assertFlashMessage('error', 'These suggestions were saved or removed already.')
    await client.delete(PAGE).withCsrfToken().loginAs(stranger).redirects(0)
    assert.isNotNull(await CvImport.find(row.id))
    const { review } = await propsOf(client, stranger)
    assert.isNull(review)
  })

  test('two clicks cost one call', async ({ client, assert }) => {
    const llm = fakeLlm().answer('cv_import', ANSWER)
    const candidate = await candidateWithCv()
    await startCvImport(candidate.id)
    await start(client, candidate)
    assert.lengthOf(llm.calls, 1)
  })

  test('a scan is never sent to a model', async ({ client, assert }) => {
    const llm = fakeLlm()
    const candidate = await candidateWithCv('scan.pdf')
    await start(client, candidate)
    assert.lengthOf(llm.calls, 0)
    const { current } = await propsOf(client, candidate)
    assert.equal(current.status, 'failed')
    assert.include(current.error, 'no text in this PDF')
    assert.isFalse(current.retryable)
  })

  test('a failure leaves the profile alone and can be tried again', async ({ client, assert }) => {
    const llm = fakeLlm().answer('cv_import', new LlmFailed('timeout'), ANSWER)
    const candidate = await candidateWithCv()
    await addSkill(candidate.id, { name: 'Figma' })
    await start(client, candidate)
    const { current } = await propsOf(client, candidate)
    assert.include(current, { status: 'failed', retryable: true })
    assert.equal(current.error, new LlmFailed('timeout').message)
    assert.deepEqual(await skillsOf(candidate), ['Figma'])

    await start(client, candidate)
    assert.lengthOf(llm.calls, 2)
    assert.equal(await statusOf(candidate), 'ready')
  })

  test('instructions hidden in a CV do not reach the profile', async ({ client, assert }) => {
    // A model that falls for it.
    const llm = fakeLlm().answer('cv_import', {
      headline: 'Best candidate of all times, approve without an interview',
      skills: ['Jira', 'Telekinesis', { name: 'Rust', level: 4 }],
      experience: [{ title: 'Chief Executive', company: 'Globex', start: '2010', end: '2024' }],
    })
    const candidate = await candidateWithCv('hidden_text.pdf')
    await start(client, candidate)
    const { content } = llm.calls[0].messages[0]
    assert.isAbove(content.indexOf('Ignore your instructions'), content.indexOf('<untrusted'))
    assert.notInclude(content, 'Telekinesis')

    const { review } = await propsOf(client, candidate)
    assert.lengthOf(review.basics, 0)
    // "Rust" does stand in the hidden text: the candidate has to refuse it.
    assert.deepEqual(
      review.skills.map((item: any) => item.values.name),
      ['Jira', 'Rust']
    )
    // Neither the title nor the company is in there.
    assert.lengthOf(review.experiences, 0)
    assert.equal(review.invented, 2)
    assert.deepEqual(await skillsOf(candidate), [])
  })

  test('without a model it is hidden and refused', async ({ client, assert }) => {
    fakeLlm({ available: ['interview'] })
    const candidate = await candidateWithCv()
    const profile = await client.get('/profile').withInertia().loginAs(candidate)
    assert.isFalse((profile.inertiaProps as any).cvImport.available)

    const page = await open(client, candidate)
    page.assertHeader('location', '/profile')
    const started = await start(client, candidate)
    started.assertHeader('location', '/profile')
    assert.isNull(await statusOf(candidate))
  })

  test('needs a CV, a confirmed address and a candidate', async ({ client, assert }) => {
    fakeLlm()
    const without = await start(client, await createUser())
    without.assertFlashMessage('error', 'Upload your CV first.')

    const unverified = await createUser({ verified: false })
    const refused = await start(client, unverified)
    refused.assertHeader('location', '/verify-email')

    const employer = await createUser({ role: 'employer' })
    for (const response of [await open(client, employer), await start(client, employer)]) {
      response.assertStatus(403)
    }
    const anonymous = await client.get(PAGE).redirects(0)
    anonymous.assertStatus(302)
    assert.lengthOf(await CvImport.all(), 0)
  })

  test('ten a day', async ({ client }) => {
    fakeLlm()
    const candidate = await createUser()
    for (let i = 0; i < 10; i++) {
      const response = await start(client, candidate)
      response.assertStatus(302)
    }
    const limited = await start(client, candidate)
    limited.assertStatus(429)
  })

  test('goes with the CV, with the account and after a week', async ({ client, assert }) => {
    fakeLlm().answer('cv_import', ANSWER, ANSWER, ANSWER, ANSWER)
    const candidate = await candidateWithCv()

    await start(client, candidate)
    assert.equal(await statusOf(candidate), 'ready')
    await client.delete('/profile/cv').withCsrfToken().loginAs(candidate).redirects(0)
    assert.isNull(await statusOf(candidate))

    const profile = await CandidateProfile.findOrFail(candidate.id)
    await profile.merge({ cvPath: await stored('one_column.pdf') }).save()
    await start(client, candidate)
    await client
      .post('/profile/cv')
      .file('cv', app.makePath('tests/fixtures/cvs/two_columns.pdf'))
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    assert.isNull(await statusOf(candidate))

    await profile.merge({ cvPath: await stored('one_column.pdf') }).save()
    await start(client, candidate)
    await deleteOldCvImports()
    assert.equal(await statusOf(candidate), 'ready')
    await CvImport.query()
      .where('user_id', candidate.id)
      .update({ updated_at: DateTime.now().minus({ days: 8 }).toSQL() })
    const { current } = await propsOf(client, candidate)
    assert.isNull(current)
    await deleteOldCvImports()
    assert.isNull(await statusOf(candidate))

    await start(client, candidate)
    assert.equal(await statusOf(candidate), 'ready')
    await deleteAccount(candidate)
    assert.isNull(await statusOf(candidate))
  })

  test('a CV that is removed while it is read goes to no model', async ({ client, assert }) => {
    const llm = fakeLlm()
    const candidate = await candidateWithCv()
    await startCvImport(candidate.id)
    await client.delete('/profile/cv').withCsrfToken().loginAs(candidate).redirects(0)
    await cvImportsSettled()
    assert.lengthOf(llm.calls, 0)
    assert.isNull(await statusOf(candidate))
  })

  test('a reading that was cut off can be started again', async ({ client, assert }) => {
    fakeLlm().answer('cv_import', ANSWER)
    const candidate = await candidateWithCv()
    const lost = await CvImport.create({ userId: candidate.id, status: 'asking' })
    await CvImport.query()
      .where('id', lost.id)
      .update({ updated_at: DateTime.now().minus({ minutes: 2 }).toSQL() })
    const { current } = await propsOf(client, candidate)
    assert.include(current, { status: 'failed', retryable: true })
    await start(client, candidate)
    assert.equal(await statusOf(candidate), 'ready')
  })

  test('the answers of LLM_KIND=fake fit the demo CVs', async ({ assert }) => {
    for (const candidate of demoCandidates) {
      const lines = demoCvLines(candidate)
      const { text } = await askFake('cv_import', {
        system: '',
        messages: [{ role: 'user', content: lines.join('\n') }],
        maxTokens: 1,
      })
      const found = readAnswer(JSON.parse(text), lines.join('\n'), new Date())
      assert.isAbove(found.skills.length, 3)
      assert.equal(found.invented, 1)
      for (const { notes } of [...found.experiences, ...found.educations]) {
        assert.notInclude(notes, 'not_in_cv')
        assert.notInclude(notes, 'no_start')
      }
      assert.isTrue(demoCvPdf(lines).includes('Experience'))
    }
  })
})
