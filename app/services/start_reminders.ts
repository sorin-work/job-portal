import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Company from '#models/company'
import Project from '#models/project'
import ProjectPerson from '#models/project_person'
import StartReminderNotification from '#mails/start_reminder_notification'
import { companyWithClient } from '#domain/house'
import { isLate, isReminderTime, mayRemind } from '#domain/project_start'
import { nextStart } from '#domain/skill_tests'
import { localTime } from '#domain/weeks'
import { onHold, progressOf } from '#services/start_progress'
import { attemptsOf, facts, offeredTests } from '#services/skill_test_service'

/**
 * Reminds people of what they still have to do before a project starts: one
 * email a week at most, about all their projects together, on a working day
 * by their own clock. Nobody who waits for the company gets one.
 */

type Trx = TransactionClientContract

/**
 * Tests that somebody cannot take now: not offered any more, or to be waited
 * for after a try. Of the list only the reminder leaves them out, and nobody
 * in the company learns that it did.
 */
export async function testsToWaitFor(userId: number, testIds: number[], trx?: Trx) {
  if (!testIds.length) return new Set<number>()
  const now = new Date()
  const offered = await offeredTests(trx).whereIn('id', testIds)
  const attempts = await attemptsOf(userId, trx)
  return new Set(
    testIds.filter((id) => {
      const mine = attempts.filter((attempt) => attempt.skillTestId === id)
      // Passed and kept for themselves: a click is all it takes.
      if (mine.some(({ validUntil }) => validUntil && validUntil.toJSDate() > now)) return false
      if (mine.some(({ status }) => status === 'running')) return false
      return !offered.some((test) => test.id === id) || nextStart(mine.map(facts), now) !== null
    })
  )
}

export type OpenWork = {
  placeId: number
  project: string
  company: string
  startsOn: string
  /** Steps they can do something about now. */
  open: number
  /** When the oldest and the newest of them were asked for. */
  since: Date
  latest: Date
}

/** Per project what somebody can do now. Projects where they cannot are left out. */
export async function openWorkOf(userId: number, trx?: Trx): Promise<OpenWork[]> {
  const people = await ProjectPerson.query({ client: trx })
    .where({ candidate_id: userId, status: 'placed' })
    .orderBy('id')
  if (!people.length) return []
  const all = await progressOf(people, trx)
  const busy = people.filter((person) => all.get(person.id)!.withPerson.length)
  if (!busy.length) return []
  const steps = (person: ProjectPerson) => {
    const mine = all.get(person.id)!
    return mine.steps.filter((step) => mine.withPerson.includes(step.id))
  }
  const later = await testsToWaitFor(
    userId,
    busy.flatMap((person) => steps(person).flatMap(({ skillTestId }) => skillTestId ?? [])),
    trx
  )
  const placed: Array<{ person_id: number; at: Date }> = await (trx ?? db)
    .from('project_events')
    .whereIn(
      'person_id',
      busy.map(({ id }) => id)
    )
    .where('kind', 'placed')
    .groupBy('person_id')
    .select('person_id')
    .max('created_at as at')
  const placedAt = new Map(placed.map((row) => [row.person_id, row.at]))

  const work: OpenWork[] = []
  for (const person of busy) {
    const now = steps(person).filter((step) => !later.has(step.skillTestId!))
    if (!now.length) continue
    const project = await Project.findOrFail(person.projectId, { client: trx })
    if (await onHold(project, trx)) continue
    const company = await Company.findOrFail(project.companyId, { client: trx })
    const { documents } = all.get(person.id)!
    const asked = now.map((step) =>
      Math.max(
        (placedAt.get(person.id) ?? person.createdAt.toJSDate()).getTime(),
        step.askedAt.toMillis(),
        documents.get(step.id)?.checkedAt?.toMillis() ?? 0
      )
    )
    work.push({
      placeId: person.id,
      project: project.title,
      company: companyWithClient(company.name, project.client),
      startsOn: person.startsOn ?? project.startsOn,
      open: now.length,
      since: new Date(Math.min(...asked)),
      latest: new Date(Math.max(...asked)),
    })
  }
  return work
}

/** The scheduler's part. Answers how many got an email. */
export async function remindLateStarters(now = new Date()) {
  const at = DateTime.fromJSDate(now)
  const { rows } = await db.rawQuery(
    `SELECT DISTINCT person.candidate_id AS id,
            coalesce(settings.time_zone, preferences.time_zone, 'UTC') AS zone
     FROM project_people AS person
     JOIN projects AS project ON project.id = person.project_id
     LEFT JOIN notification_settings AS settings ON settings.user_id = person.candidate_id
     LEFT JOIN candidate_preferences AS preferences ON preferences.user_id = person.candidate_id
     LEFT JOIN project_start_reminders AS last ON last.user_id = person.candidate_id
     WHERE person.status = 'placed'
       AND (project.ends_on IS NULL OR project.ends_on >= ?)
       AND EXISTS (SELECT 1 FROM project_steps AS step WHERE step.project_id = project.id)
       AND (last.sent_at IS NULL OR last.sent_at <= ?)
     ORDER BY 1`,
    [at.minus({ days: 2 }).toISODate(), at.minus({ days: 7 }).toJSDate()]
  )
  // Most have nothing to do, and that is quick to see for all of them at once.
  const awake = rows.filter(({ zone }: { zone: string }) => isReminderTime(localTime(zone, now)))
  const busy = await withSomethingToDo(awake.map(({ id }: { id: number }) => id))
  let sent = 0
  for (const { id, zone } of awake) {
    if (!busy.has(id)) continue
    try {
      if (await remind(id, localTime(zone, now).day, now)) sent += 1
    } catch (error) {
      logger.error({ err: error, userId: id }, 'could not remind somebody of a list')
    }
  }
  return sent
}

async function withSomethingToDo(userIds: number[]) {
  const people = await ProjectPerson.query()
    .whereIn('candidate_id', userIds)
    .where('status', 'placed')
    .orderBy('id')
  const all = await progressOf(people)
  return new Set(
    people.filter(({ id }) => all.get(id)!.withPerson.length).map((person) => person.candidateId)
  )
}

async function remind(userId: number, today: string, now: Date) {
  return db.transaction(async (trx) => {
    // Another scheduler, or the account is being deleted.
    const user = await trx.from('users').where('id', userId).forUpdate().first()
    if (!user) return false
    const work = await openWorkOf(userId, trx)
    if (!work.some((one) => isLate(one, now, today))) return false
    const row = await trx.from('project_start_reminders').where('user_id', userId).first()
    const last = row ? { sentAt: row.sent_at as Date, unheard: row.unheard as number } : null
    const latest = new Date(Math.max(...work.map((one) => one.latest.getTime())))
    if (!mayRemind(last, latest, now)) return false
    const unheard = last && latest <= last.sentAt ? last.unheard + 1 : 1
    const message = await StartReminderNotification.about(userId, trx)
    if (!message) return false
    const values = { sent_at: now, unheard }
    if (row) await trx.from('project_start_reminders').where('user_id', userId).update(values)
    else await trx.table('project_start_reminders').insert({ user_id: userId, ...values })
    await mail.sendLater(message, { client: trx })
    return true
  })
}
