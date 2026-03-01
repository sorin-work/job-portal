import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import ApplicationNote from '#models/application_note'
import ApplicationRating from '#models/application_rating'
import { addMember, createApplication, createCompany, createJob } from '#tests/helpers'

test.group('Notes and ratings', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('members add notes and only delete their own', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const member = await addMember(company)
    const job = await createJob(company)
    const application = await createApplication(job)

    await client
      .post(`/employer/applications/${application.id}/notes`)
      .form({ body: 'Strong on databases.' })
      .withCsrfToken()
      .loginAs(member)
    const note = await ApplicationNote.findByOrFail('application_id', application.id)
    assert.equal(note.authorId, member.id)

    await client
      .delete(`/employer/applications/${application.id}/notes/${note.id}`)
      .withCsrfToken()
      .loginAs(owner)
    assert.isNotNull(await ApplicationNote.find(note.id))

    await client
      .delete(`/employer/applications/${application.id}/notes/${note.id}`)
      .withCsrfToken()
      .loginAs(member)
    assert.isNull(await ApplicationNote.find(note.id))
  })

  test('each member has one rating, which they can change', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const member = await addMember(company)
    const job = await createJob(company)
    const application = await createApplication(job)

    for (const [user, score] of [
      [owner, 2],
      [member, 5],
      [member, 4],
    ] as const) {
      await client
        .post(`/employer/applications/${application.id}/rating`)
        .form({ score })
        .withCsrfToken()
        .loginAs(user)
    }

    const ratings = await ApplicationRating.query().where('application_id', application.id)
    assert.sameMembers(
      ratings.map((r) => r.score),
      [2, 4]
    )
    const page = await client
      .get(`/employer/applications/${application.id}`)
      .withInertia()
      .loginAs(owner)
    page.assertInertiaPropsContains({ application: { rating: { average: 3, mine: 2 } } })
  })

  test('scores outside 1 to 5 are refused', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const application = await createApplication(job)
    await client
      .post(`/employer/applications/${application.id}/rating`)
      .form({ score: 9 })
      .withCsrfToken()
      .loginAs(owner)
    assert.lengthOf(await ApplicationRating.all(), 0)
  })

  test('another company cannot write notes', async ({ client, assert }) => {
    const mine = await createCompany()
    const theirs = await createCompany()
    const job = await createJob(theirs.company)
    const application = await createApplication(job)
    const response = await client
      .post(`/employer/applications/${application.id}/notes`)
      .form({ body: 'Sneaky' })
      .withCsrfToken()
      .loginAs(mine.owner)
    response.assertStatus(404)
    assert.lengthOf(await ApplicationNote.all(), 0)
  })
})
