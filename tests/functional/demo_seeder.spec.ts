import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import DemoSeeder from '#database/seeders/demo_seeder'
import User from '#models/user'
import Job from '#models/job'
import Application from '#models/application'
import Interview from '#models/interview'
import { interviewTranscript } from '#services/interview_service'

test.group('Demo seeder', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('creates the demo accounts once', async ({ assert }) => {
    await new DemoSeeder(db.connection()).run()
    const before = await Job.all()
    const jobs = before.length
    await new DemoSeeder(db.connection()).run()

    assert.lengthOf(await Job.all(), jobs)
    const demo = await User.verifyCredentials('demo@example.com', 'demo-password')
    assert.equal(demo.role, 'employer')
    const applications = await Application.all()
    assert.isAbove(applications.length, 5)
    assert.isTrue(applications.some((a) => a.anonymisedAt !== null))
    for (const email of ['candidate@example.com', 'employer@example.com', 'admin@example.com']) {
      assert.isNotNull(await User.findBy('email', email))
    }
    const interviews = await Interview.query().orderBy('status')
    assert.deepEqual(
      interviews.map((interview) => interview.status),
      ['finished', 'invited']
    )
    const transcript = await interviewTranscript(interviews[0].id)
    assert.isAbove(transcript!.exchanges.length, 3)
  })
})
