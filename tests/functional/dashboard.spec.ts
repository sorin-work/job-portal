import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { createApplication, createCompany, createJob } from '#tests/helpers'

test.group('Employer dashboard', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test("counts the company's own adverts and applicants only", async ({ client }) => {
    const mine = await createCompany()
    const theirs = await createCompany()
    const job = await createJob(mine.company)
    await createJob(mine.company, { status: 'draft' })
    await createApplication(job)
    await createApplication(job, undefined, 'interview')
    const other = await createJob(theirs.company)
    await createApplication(other)

    const page = await client.get('/employer').withInertia().loginAs(mine.owner)
    page.assertInertiaPropsContains({
      counts: {
        jobs: { published: 1, draft: 1 },
        stages: { new: 1, interview: 1 },
        applicationsLastWeek: 2,
      },
    })
  })
})
