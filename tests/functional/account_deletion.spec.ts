import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import app from '@adonisjs/core/services/app'
import Application from '#models/application'
import ApplicationAnswer from '#models/application_answer'
import ApplicationNote from '#models/application_note'
import CandidateProfile from '#models/candidate_profile'
import CompanyMember from '#models/company_member'
import ScreeningQuestion from '#models/screening_question'
import User from '#models/user'
import { cvExists } from '#services/cv_storage'
import { addMember, createCompany, createJob, createUser } from '#tests/helpers'

const cvFile = app.makePath('tests/fixtures', 'cv.pdf')

test.group('Deleting an account', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a candidate is removed and their applications are anonymised', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const question = await ScreeningQuestion.create({
      jobId: job.id,
      prompt: 'Why us?',
      kind: 'text',
      required: true,
      position: 0,
    })
    const candidate = await createUser({ password: 'candidate-password', fullName: 'Ana Pop' })

    await client
      .post('/profile/cv')
      .file('cv', cvFile)
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    await client
      .post(`${job.path}/apply`)
      .field('coverLetter', 'Personal story')
      .field(`answers[q${question.id}]`, 'Because')
      .field('useProfileCv', 'true')
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    const application = await Application.findByOrFail('job_id', job.id)
    await ApplicationNote.create({
      applicationId: application.id,
      authorId: owner.id,
      body: 'Good',
    })
    const profile = await CandidateProfile.findOrFail(candidate.id)
    const files = [profile.cvPath!, application.cvPath!]

    await client
      .post('/account/delete')
      .form({ password: 'candidate-password' })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)

    assert.isNull(await User.find(candidate.id))
    await application.refresh()
    assert.isNull(application.candidateId)
    assert.equal(application.candidateName, 'Deleted candidate')
    assert.isNull(application.candidateEmail)
    assert.isNull(application.coverLetter)
    assert.isNull(application.cvPath)
    assert.isNotNull(application.anonymisedAt)
    assert.lengthOf(await ApplicationAnswer.query().where('application_id', application.id), 0)
    for (const key of files) {
      assert.isFalse(await cvExists(key))
    }
    // The company's own notes stay.
    assert.lengthOf(await ApplicationNote.query().where('application_id', application.id), 1)
  })

  test('the wrong password deletes nothing', async ({ client, assert }) => {
    const candidate = await createUser({ password: 'candidate-password' })
    await client
      .post('/account/delete')
      .form({ password: 'nope' })
      .withCsrfToken()
      .loginAs(candidate)
    assert.isNotNull(await User.find(candidate.id))
  })

  test('the only owner of a company with members must hand over first', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany({ ownerEmail: 'only-owner@example.com' })
    await addMember(company)
    const owner = await User.findByOrFail('email', 'only-owner@example.com')
    owner.password = 'owner-password'
    await owner.save()

    await client
      .post('/account/delete')
      .form({ password: 'owner-password' })
      .withCsrfToken()
      .loginAs(owner)
    assert.isNotNull(await User.find(owner.id))
  })

  test('the last member leaving closes the published adverts', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    owner.password = 'owner-password'
    await owner.save()
    const job = await createJob(company)

    await client
      .post('/account/delete')
      .form({ password: 'owner-password' })
      .withCsrfToken()
      .loginAs(owner)

    assert.isNull(await User.find(owner.id))
    assert.lengthOf(await CompanyMember.query().where('company_id', company.id), 0)
    await job.refresh()
    assert.equal(job.status, 'closed')
  })
})
