import { test } from '@japa/runner'
import { TEAM_MAIL_KEYS } from '#domain/house'
import { MAIL_KINDS, isAtBell, kindOf, mailsOf } from '#domain/mail_kinds'
import {
  KIND_KEYS,
  cleanChoices,
  isKind,
  kindsFor,
  lastSummaryTime,
  unreadText,
  wayOf,
  waysFor,
} from '#domain/notification_kinds'

test.group('Notifications: kinds and choices', () => {
  test('whoever chose nothing gets an email at once', ({ assert }) => {
    for (const kind of KIND_KEYS) assert.equal(wayOf({}, kind), 'now')
    assert.equal(wayOf({ moves: 'daily' }, 'moves'), 'daily')
    assert.equal(wayOf({ moves: 'daily' }, 'invitations'), 'now')
  })

  test('news about talks cannot wait for a summary', ({ assert }) => {
    assert.deepEqual(waysFor('talks'), ['now', 'here'])
    assert.equal(wayOf({ talks: 'daily' }, 'talks'), 'now')
    assert.equal(wayOf({ talks: 'here' }, 'talks'), 'here')
  })

  test('only known kinds and what differs from the default are stored', ({ assert }) => {
    const choices = {
      moves: 'here',
      talks: 'daily',
      interviews: 'now',
      work: 'never',
      other: 'here',
    }
    assert.deepEqual(cleanChoices(choices), { moves: 'here' })
    assert.isFalse(isKind('constructor'))
  })

  test('mail about the account and money has no kind to choose', ({ assert }) => {
    for (const mail of ['verify_email', 'password_reset', 'company_invitation'] as const) {
      assert.isNull(kindOf(mail))
      assert.isFalse(isAtBell(mail), `${mail} has a secret in its link`)
    }
    assert.isNull(kindOf('invoice_update'))
    assert.isTrue(isAtBell('invoice_update'))
    assert.isTrue(isAtBell('new_application'))
  })

  test('every kind has an email, and every topic of a team is a kind', ({ assert }) => {
    for (const kind of KIND_KEYS) assert.isNotEmpty(mailsOf([kind]), kind)
    for (const topic of TEAM_MAIL_KEYS) assert.isTrue(isKind(topic), topic)
    assert.notInclude(mailsOf(KIND_KEYS), 'password_reset')
    assert.isEmpty(mailsOf([]))
    assert.equal(MAIL_KINDS.notification_summary, 'always')
  })

  test('candidates and teams choose for different kinds, both for talks', ({ assert }) => {
    const candidate = kindsFor({ applies: true, hires: false })
    const team = kindsFor({ applies: false, hires: true })
    assert.deepEqual(
      candidate.filter((kind) => team.includes(kind)),
      ['talks']
    )
    assert.includeMembers(team, TEAM_MAIL_KEYS)
    assert.lengthOf([...new Set([...candidate, ...team])], KIND_KEYS.length)
  })

  test('the number in words', ({ assert }) => {
    assert.equal(unreadText(1), '1 unread notification')
    assert.equal(unreadText(12), '12 unread notifications')
  })
})

test.group('Notifications: when the summary leaves', () => {
  const last = (now: string, zone: string) => lastSummaryTime(new Date(now), zone).toISOString()

  test('eight in the morning, by the clock of the reader', ({ assert }) => {
    assert.equal(last('2027-01-15T07:30:00Z', 'Europe/Berlin'), '2027-01-15T07:00:00.000Z')
    assert.equal(last('2027-01-15T06:59:00Z', 'Europe/Berlin'), '2027-01-14T07:00:00.000Z')
    assert.equal(last('2027-01-15T07:00:00Z', 'Europe/Berlin'), '2027-01-15T07:00:00.000Z')
    // Already tomorrow there, and still yesterday here.
    assert.equal(last('2027-01-15T23:30:00Z', 'Asia/Tokyo'), '2027-01-15T23:00:00.000Z')
    assert.equal(last('2027-01-15T01:00:00Z', 'America/Los_Angeles'), '2027-01-14T16:00:00.000Z')
    assert.equal(last('2027-01-15T12:00:00Z', 'UTC'), '2027-01-15T08:00:00.000Z')
  })

  test('also on the days on which the clocks change', ({ assert }) => {
    assert.equal(last('2027-03-28T06:30:00Z', 'Europe/Berlin'), '2027-03-28T06:00:00.000Z')
    assert.equal(last('2027-03-28T05:30:00Z', 'Europe/Berlin'), '2027-03-27T07:00:00.000Z')
    assert.equal(last('2027-10-31T06:30:00Z', 'Europe/Berlin'), '2027-10-30T06:00:00.000Z')
    assert.equal(last('2027-10-31T07:30:00Z', 'Europe/Berlin'), '2027-10-31T07:00:00.000Z')
  })
})
