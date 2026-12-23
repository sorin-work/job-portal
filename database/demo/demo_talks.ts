import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import type Job from '#models/job'
import Talk from '#models/talk'
import TalkSlot from '#models/talk_slot'
import type User from '#models/user'

const ZONE = 'Europe/Berlin'
const MINUTES = 45

/** The next working days, far enough ahead that every time is still on offer. */
function workingDays(count: number) {
  const days: DateTime[] = []
  let day = DateTime.now().setZone(ZONE).startOf('day').plus({ days: 1 })
  while (days.length < count) {
    day = day.plus({ days: 1 })
    if (day.weekday <= 5) days.push(day)
  }
  return days
}

/**
 * Times for candidate@example.com to pick from, and one of them that somebody
 * else has booked: the team sees that it is taken, the candidate sees nothing.
 */
export async function seedDemoTalks(job: Job, team: User, client: TransactionClientContract) {
  const [first, second] = workingDays(2)
  const times = [
    first.set({ hour: 10 }),
    first.set({ hour: 15 }),
    second.set({ hour: 9, minute: 30 }),
    second.set({ hour: 14 }),
  ]
  const offer = async (application: Application, on: DateTime[]) => {
    const talk = await Talk.create(
      {
        applicationId: application.id,
        status: 'open',
        minutes: MINUTES,
        placeKind: 'link',
        place: 'https://meet.example.com/backend-team',
        message: 'A first talk about the team and what you would work on. No preparation needed.',
        uid: randomUUID(),
        teamZone: ZONE,
      },
      { client }
    )
    await client.table('talk_people').insert({ talk_id: talk.id, user_id: team.id })
    const slots = await TalkSlot.createMany(
      on.map((at) => ({
        talkId: talk.id,
        startsAt: at,
        endsAt: at.plus({ minutes: MINUTES }),
      })),
      { client }
    )
    return { talk, slots }
  }

  const applications = await Application.query({ client })
    .where('job_id', job.id)
    .whereNotNull('candidate_id')
    .whereNotIn('status', ['hired', 'rejected', 'withdrawn'])
    .orderBy('id')
  const own = applications.find((row) => row.candidateEmail === 'candidate@example.com')
  const other = applications.find((row) => row.candidateEmail !== 'candidate@example.com')
  if (own) await offer(own, times)
  if (!other) return
  const { talk, slots } = await offer(other, times.slice(1, 2))
  talk.merge({
    status: 'booked',
    slotId: slots[0].id,
    candidateZone: ZONE,
    revision: 1,
    revisedAt: DateTime.now().startOf('second'),
  })
  await talk.save()
  await client.rawQuery(
    `UPDATE talk_people SET busy = tstzrange(?::timestamptz, ?::timestamptz, '[)') WHERE talk_id = ?`,
    [slots[0].startsAt.toJSDate(), slots[0].endsAt.toJSDate(), talk.id]
  )
}
