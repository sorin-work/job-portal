import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import DemoSeeder from '#database/seeders/demo_seeder'
import User from '#models/user'
import Company from '#models/company'
import Job from '#models/job'
import Application from '#models/application'
import Interview from '#models/interview'
import InterviewScorecard from '#models/interview_scorecard'
import { findQuote } from '#domain/quotes'
import { offeredTests } from '#services/skill_test_service'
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
    // Everything a fresh installation can offer at once, and a badge to see.
    const offered = await offeredTests()
    assert.deepEqual(offered.map((bank) => bank.name).sort(), ['PostgreSQL', 'TypeScript'])
    assert.isTrue(
      applications.some((a) => a.profileSnapshot?.skills.some((skill) => skill.testPassed))
    )
    const house = await Company.query().where('is_house', true).preload('members').firstOrFail()
    assert.lengthOf(house.members, 0)
    const own = await Job.findByOrFail('company_id', house.id)
    assert.equal(own.client, 'a logistics company in Rotterdam')
    const interviews = await Interview.query().orderBy('status')
    assert.deepEqual(
      interviews.map((interview) => interview.status),
      ['finished', 'invited']
    )
    const transcript = await interviewTranscript(interviews[0].id)
    assert.isAbove(transcript!.exchanges.length, 3)

    // Its scorecard is one the app could have made itself.
    const card = await InterviewScorecard.query().preload('corrections').firstOrFail()
    assert.deepEqual(
      card.topics!.map((topic) => topic.title),
      transcript!.topics.map((topic) => topic.title)
    )
    assert.lengthOf(card.corrections, 1)
    assert.isTrue(card.topics!.some((topic) => topic.score === null))
    for (const [index, topic] of card.topics!.entries()) {
      const answers = transcript!.exchanges.filter((exchange) => exchange.topic === index)
      for (const quote of topic.quotes) {
        assert.isTrue(answers.some(({ answer }) => findQuote(quote, answer!) !== null))
      }
    }
  })
})
