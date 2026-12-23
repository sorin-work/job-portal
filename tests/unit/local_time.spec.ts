import { test } from '@japa/runner'
import {
  dayIn,
  formatOffset,
  formatSpan,
  formatWhen,
  formatZone,
  isClockTime,
  momentsAt,
} from '#domain/local_time'

const moments = (date: string, time: string, zone: string) =>
  momentsAt(date, time, zone).map((at) => at.toISOString().slice(0, 16))

test.group('What a typed time means', () => {
  test('winter and summer have their own offsets', ({ assert }) => {
    assert.deepEqual(moments('2027-01-12', '10:00', 'Europe/Berlin'), ['2027-01-12T09:00'])
    assert.deepEqual(moments('2027-07-12', '10:00', 'Europe/Berlin'), ['2027-07-12T08:00'])
    // The same talk every week, across the change of the last Sunday in March.
    assert.deepEqual(moments('2027-03-26', '10:00', 'Europe/Berlin'), ['2027-03-26T09:00'])
    assert.deepEqual(moments('2027-03-29', '10:00', 'Europe/Berlin'), ['2027-03-29T08:00'])
  })

  test('an hour that is skipped does not exist', ({ assert }) => {
    assert.deepEqual(moments('2027-03-28', '01:59', 'Europe/Berlin'), ['2027-03-28T00:59'])
    for (const time of ['02:00', '02:30', '02:59']) {
      assert.deepEqual(moments('2027-03-28', time, 'Europe/Berlin'), [])
    }
    assert.deepEqual(moments('2027-03-28', '03:00', 'Europe/Berlin'), ['2027-03-28T01:00'])
    assert.deepEqual(moments('2027-03-14', '02:30', 'America/New_York'), [])
  })

  test('an hour that comes twice means two moments, in order', ({ assert }) => {
    assert.deepEqual(moments('2027-10-31', '02:30', 'Europe/Berlin'), [
      '2027-10-31T00:30',
      '2027-10-31T01:30',
    ])
    assert.deepEqual(moments('2027-10-31', '01:59', 'Europe/Berlin'), ['2027-10-30T23:59'])
    assert.deepEqual(moments('2027-10-31', '03:00', 'Europe/Berlin'), ['2027-10-31T02:00'])
    assert.deepEqual(moments('2027-11-07', '01:30', 'America/New_York'), [
      '2027-11-07T05:30',
      '2027-11-07T06:30',
    ])
  })

  test('half hours, the edges of the date line and zones without summer time', ({ assert }) => {
    // Lord Howe Island moves its clocks by 30 minutes.
    assert.deepEqual(moments('2027-10-03', '02:15', 'Australia/Lord_Howe'), [])
    assert.lengthOf(moments('2027-04-04', '01:45', 'Australia/Lord_Howe'), 2)
    assert.deepEqual(moments('2027-03-01', '00:00', 'Pacific/Kiritimati'), ['2027-02-28T10:00'])
    assert.deepEqual(moments('2027-03-01', '23:59', 'Pacific/Pago_Pago'), ['2027-03-02T10:59'])
    assert.deepEqual(moments('2027-03-28', '02:30', 'Asia/Kolkata'), ['2027-03-27T21:00'])
    assert.deepEqual(moments('2027-03-28', '02:30', 'UTC'), ['2027-03-28T02:30'])
  })

  test('only times a clock can show', ({ assert }) => {
    for (const time of ['00:00', '09:05', '23:59']) assert.isTrue(isClockTime(time))
    for (const time of ['24:00', '9:00', '10:60', '10:00:00', '', null, 5]) {
      assert.isFalse(isClockTime(time))
    }
  })
})

test.group('Times in words', () => {
  const from = new Date('2027-03-02T09:00:00Z')
  const to = new Date('2027-03-02T09:30:00Z')

  test('always with the zone', ({ assert }) => {
    assert.equal(
      formatWhen(from, to, 'America/New_York').replace(/^Tuesday,/, 'Tuesday'),
      'Tuesday 2 March 2027, 04:00 to 04:30, America/New York (GMT-5)'
    )
    assert.equal(formatZone(from, 'Europe/Berlin'), 'Europe/Berlin (GMT+1)')
    assert.equal(
      formatZone(new Date('2027-07-02T09:00:00Z'), 'Europe/Berlin'),
      'Europe/Berlin (GMT+2)'
    )
  })

  test('the day is the one in the zone', ({ assert }) => {
    const late = new Date('2027-03-02T23:30:00Z')
    assert.equal(dayIn('UTC', late), '2027-03-02')
    assert.equal(dayIn('Asia/Tokyo', late), '2027-03-03')
    assert.equal(dayIn('America/New_York', new Date('2027-03-02T02:00:00Z')), '2027-03-01')
  })

  test('the two times of the hour that comes twice are told apart', ({ assert }) => {
    const [first, second] = momentsAt('2027-10-31', '02:30', 'Europe/Berlin')
    assert.equal(formatOffset(first, 'Europe/Berlin'), 'GMT+2')
    assert.equal(formatOffset(second, 'Europe/Berlin'), 'GMT+1')
    assert.equal(formatSpan(first, second, 'Europe/Berlin'), '02:30 (GMT+2) to 02:30 (GMT+1)')
  })
})
