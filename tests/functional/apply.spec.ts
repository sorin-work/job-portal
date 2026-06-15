import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import app from '@adonisjs/core/services/app'
import Application from '#models/application'
import ScreeningQuestion from '#models/screening_question'
import CandidateProfile from '#models/candidate_profile'
import { cvExists } from '#services/cv_storage'
import mail from '@adonisjs/mail/services/main'
import NewApplicationNotification from '#mails/new_application_notification'
import ApplicationReceivedNotification from '#mails/application_received_notification'
import { createCompany, createJob, createUser } from '#tests/helpers'

const cvFile = app.makePath('tests/fixtures', 'cv.pdf')

async function setup() {
  const { company, owner } = await createCompany({ name: 'Applyco' })
  const job = await createJob(company, { title: 'Support Engineer' })
  const required = await ScreeningQuestion.create({
    jobId: job.id,
    prompt: 'Can you work weekends?',
    kind: 'yes_no',
    required: true,
    position: 0,
  })
  const optional = await ScreeningQuestion.create({
    jobId: job.id,
    prompt: 'Anything else?',
    kind: 'text',
    required: false,
    position: 1,
  })
  return { company, owner, job, required, optional }
}

test.group('Applying', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('a candidate applies with a cv, a cover letter and answers', async ({ client, assert }) => {
    const { job, required } = await setup()
    const candidate = await createUser({ fullName: 'Ana Pop' })

    const response = await client
      .post(`${job.path}/apply`)
      .field('coverLetter', 'I have supported customers for four years.')
      .field(`answers[q${required.id}]`, 'yes')
      .file('cv', cvFile)
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)

    response.assertHeader('location', '/applications')
    const application = await Application.query()
      .where('job_id', job.id)
      .preload('answers')
      .firstOrFail()
    assert.equal(application.candidateName, 'Ana Pop')
    assert.equal(application.status, 'new')
    assert.deepEqual(
      application.answers.map((a) => a.answer),
      ['yes']
    )
    assert.isTrue(await cvExists(application.cvPath!))
  })

  test('the profile cv is copied, not shared', async ({ client, assert }) => {
    const { job, required } = await setup()
    const candidate = await createUser()
    await client
      .post('/profile/cv')
      .file('cv', cvFile)
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)

    await client
      .post(`${job.path}/apply`)
      .form({ useProfileCv: 'true', [`answers[q${required.id}]`]: 'no' })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)

    const profile = await CandidateProfile.findOrFail(candidate.id)
    const application = await Application.findByOrFail('job_id', job.id)
    assert.notEqual(application.cvPath, profile.cvPath)
    assert.isTrue(await cvExists(application.cvPath!))
  })

  test('a missing required answer or cv sends the form back', async ({ client, assert }) => {
    const { job } = await setup()
    const candidate = await createUser()
    await client
      .post(`${job.path}/apply`)
      .form({ coverLetter: 'Hello' })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    assert.lengthOf(await Application.all(), 0)
  })

  test('applying twice keeps one application', async ({ client, assert }) => {
    const { job, required } = await setup()
    const candidate = await createUser()
    for (let i = 0; i < 2; i++) {
      await client
        .post(`${job.path}/apply`)
        .field(`answers[q${required.id}]`, 'yes')
        .file('cv', cvFile)
        .withCsrfToken()
        .loginAs(candidate)
        .redirects(0)
    }
    assert.lengthOf(await Application.all(), 1)
  })

  test('closed adverts, employers and unverified candidates cannot apply', async ({
    client,
    assert,
  }) => {
    const { company, owner, job } = await setup()
    const closed = await createJob(company, { status: 'closed' })
    const candidate = await createUser()
    const unverified = await createUser({ verified: false })

    const onClosed = await client.get(`${closed.path}/apply`).loginAs(candidate)
    onClosed.assertStatus(404)
    const asEmployer = await client.get(`${job.path}/apply`).loginAs(owner)
    asEmployer.assertStatus(403)
    const notVerified = await client.get(`${job.path}/apply`).loginAs(unverified).redirects(0)
    notVerified.assertHeader('location', '/verify-email')
    assert.lengthOf(await Application.all(), 0)
  })

  test('signed out visitors are sent to sign in and back', async ({ client }) => {
    const { job } = await setup()
    const response = await client.get(`${job.path}/apply`).redirects(0)
    response.assertHeader('location', `/login?next=${encodeURIComponent(`${job.path}/apply`)}`)
  })

  test('candidates see their own applications only', async ({ client, assert }) => {
    const { job } = await setup()
    const mine = await createUser()
    const other = await createUser()
    await Application.create({
      jobId: job.id,
      candidateId: other.id,
      candidateName: other.fullName,
      candidateEmail: other.email,
      status: 'new',
    })
    const response = await client.get('/applications').withInertia().loginAs(mine)
    const props = response.inertiaProps as { applications: unknown[] }
    assert.lengthOf(props.applications, 0)
  })
})

test.group('Applying: team email', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('the company team hears about a new application, without candidate details', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const { job, required, owner } = await setup()
    const candidate = await createUser({ fullName: 'Secret Name' })
    await client
      .post(`${job.path}/apply`)
      .field(`answers[q${required.id}]`, 'yes')
      .file('cv', cvFile)
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)

    mails.assertQueued(ApplicationReceivedNotification, (sent) =>
      sent.message.hasTo(candidate.email)
    )
    mails.assertQueued(NewApplicationNotification, (sent) => {
      const html = sent.message.toJSON().message.html as string
      assert.notInclude(html, 'Secret Name')
      return sent.message.hasTo(owner.email)
    })
  })
})
