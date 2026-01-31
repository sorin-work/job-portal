import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import DemoSeeder from '#database/seeders/demo_seeder'
import User from '#models/user'
import Job from '#models/job'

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
    for (const email of ['candidate@example.com', 'employer@example.com', 'admin@example.com']) {
      assert.isNotNull(await User.findBy('email', email))
    }
  })
})
