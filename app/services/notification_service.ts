import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Notification from '#models/notification'
import NotificationSetting from '#models/notification_setting'
import type User from '#models/user'
import { isAtBell, kindOf, mailsOf } from '#domain/mail_kinds'
import {
  KEEP_ITEMS_DAYS,
  KIND_KEYS,
  cleanChoices,
  wayOf,
  type Choices,
  type NotificationKind,
} from '#domain/notification_kinds'
import { companiesOf, worksForSql } from '#services/company_people'
import { remake, type MailName, type QueuedMail } from '#services/mail_queue'

/**
 * The bell and what people have chosen. Everything here starts from an email
 * that is about to go out, so a feature that sends one is at the bell too.
 *
 * An item keeps the name of its email and the ids the queue had for it. What it
 * says is made from those whenever somebody looks, by the email's own
 * `fromQueue()`: with the names of now, and only for people the email would
 * still go to. An item for which there is no such email any more is deleted.
 */

/* ---------------------------------------------------------------- arriving */

type Receiver = { id: number; email: string; choices: Choices }

async function receiversOf(emails: string[]): Promise<Receiver[]> {
  const rows = await db
    .from('users')
    .leftJoin('notification_settings as settings', 'settings.user_id', 'users.id')
    .whereIn('users.email', emails)
    .select('users.id', 'users.email', 'settings.choices')
  return rows.map(({ id, email, choices }) => ({ id, email, choices: choices ?? {} }))
}

/**
 * Decides for everybody an email goes to: at once, with the daily summary, or
 * only at the bell. Puts it at the bell, leaves those in the address line who
 * get it at once, and answers whether there is anybody. Runs again when the
 * mail server was away, and adds nothing then. `message` has to be composed.
 */
export async function sortOut(
  message: QueuedMail,
  data: object,
  reference: string
): Promise<boolean> {
  const mail = message.queueName
  const kind = kindOf(mail)
  const { addressees } = message
  if (!kind && !isAtBell(mail)) return addressees.length > 0

  const people = await receiversOf(addressees)
  const way = (person: Receiver) => (kind ? wayOf(person.choices, kind) : 'now')
  if (message.path) {
    const waiting = new Set(people.filter((person) => way(person) === 'daily').map(({ id }) => id))
    await addItems(people, { mail, data, reference, path: message.path, waiting })
  }

  // Whoever has no account, such as after deleting it, cannot have chosen.
  const spared = new Set(people.filter((person) => way(person) !== 'now').map((one) => one.email))
  if (!spared.size) return addressees.length > 0
  const left = addressees.filter((email) => !spared.has(email))
  if (left.length) message.addressees = left
  return left.length > 0
}

type News = {
  mail: MailName
  data: object
  reference: string
  path: string
  /** Those who get it with the daily summary. */
  waiting: Set<number>
}

async function addItems(people: Receiver[], news: News) {
  const { mail, reference, path } = news
  const isTeam = path === '/employer' || path.startsWith('/employer/')
  const companies = isTeam ? await companiesOf(people.map(({ id }) => id)) : null
  const data = JSON.stringify(news.data)
  for (const { id: userId, email } of people) {
    const companyId = companies?.get(userId) ?? null
    // Told as somebody who has just left: the page would not open.
    if (isTeam && companyId === null) continue
    const { rows } = await db.rawQuery(
      `INSERT INTO notifications
         (user_id, company_id, mail, data, path, reference, in_summary, created_at)
       VALUES (:userId, :companyId, :mail, :data, :path, :reference, :waits, :now)
       ON CONFLICT (user_id, reference) DO NOTHING
       RETURNING id`,
      {
        ...{ userId, companyId, mail, data, path, reference },
        waits: news.waiting.has(userId),
        now: new Date(),
      } as any
    )
    if (rows.length) await replaceOlder(userId, email, { ...news, id: Number(rows[0].id) })
  }
}

/**
 * Of a talk that is moved twice, or hours that wait since yesterday, one line
 * is enough: what the new item says again, or makes untrue, goes.
 */
async function replaceOlder(userId: number, email: string, news: News & { id: number }) {
  const older = await Notification.query()
    .where({ user_id: userId, path: news.path, mail: news.mail })
    .whereNull('read_at')
    .where('id', '<', news.id)
    .orderBy('id', 'desc')
    .limit(20)
  const same = await Notification.query()
    .whereIn(
      'id',
      older.map(({ id }) => id)
    )
    .whereRaw('data = ?::jsonb', [JSON.stringify(news.data)])
    .select('id')
  const gone = new Set(same.map(({ id }) => id))
  for (const item of older) {
    if (!gone.has(item.id) && (await messageFor(item, email)) === null) gone.add(item.id)
  }
  if (gone.size) {
    await Notification.query()
      .whereIn('id', [...gone])
      .delete()
  }
}

/* ----------------------------------------------------------------- reading */

/** Items about a company are only there for people who work for it now. */
const VISIBLE = `(notifications.company_id IS NULL
  OR ${worksForSql('notifications.user_id', 'notifications.company_id')})`

/**
 * The email an item stands for, as it would be now. Null when there is none
 * any more, or not for this person; undefined when it could not be found out.
 */
async function messageFor(item: Notification, email: string) {
  try {
    const message = await remake(item.mail, item.data)
    return message?.addressees.includes(email) ? message : null
  } catch (error) {
    if ((error as { code?: string }).code === 'E_ROW_NOT_FOUND') return null
    logger.error({ err: error, notification: item.id, mail: item.mail }, 'no text for the bell')
    return undefined
  }
}

export type Line = {
  id: number
  text: string
  at: DateTime
  unread: boolean
  /** Somebody has dealt with it already. */
  settled: boolean
}

/**
 * What these items say today. Those that say nothing any more are deleted,
 * through `trx` when that has them locked.
 */
export async function linesOf(
  items: Notification[],
  email: string,
  trx?: TransactionClientContract
): Promise<Line[]> {
  const lines: Line[] = []
  const gone: number[] = []
  // Each takes a few small queries. A few at once, and never all connections.
  for (let start = 0; start < items.length; start += 5) {
    const some = items.slice(start, start + 5)
    const messages = await Promise.all(some.map((item) => messageFor(item, email)))
    for (const [index, item] of some.entries()) {
      const message = messages[index]
      if (message === null) gone.push(item.id)
      if (!message) continue
      lines.push({
        id: item.id,
        text: message.subject!,
        at: item.createdAt,
        unread: item.readAt === null,
        settled: message.settled,
      })
    }
  }
  if (gone.length) {
    await Notification.query(trx ? { client: trx } : undefined)
      .whereIn('id', gone)
      .delete()
  }
  return lines
}

const PER_PAGE = 20

/** The newest first; `before` is the id a page ends with. */
export async function itemsOf(user: User, before?: number) {
  const lines: Line[] = []
  let older: number | null = before ?? null
  // What has become pointless leaves gaps, and those are filled up.
  for (;;) {
    const query = Notification.query().where('user_id', user.id).whereRaw(VISIBLE)
    if (older !== null) query.where('id', '<', older)
    const items = await query.orderBy('id', 'desc').limit(PER_PAGE)
    lines.push(...(await linesOf(items, user.email)))
    older = items.length < PER_PAGE ? null : items[items.length - 1].id
    if (older === null || lines.length >= PER_PAGE) return { lines, older }
  }
}

/** A browser keeps what is after the # to itself. */
const PAGE = `split_part(path, '#', 1)`

/**
 * The number at the bell. Whoever opens a page has read what led there, also
 * when they came by another way, so both happen here in one query.
 */
export async function countUnread(userId: number, path: string): Promise<number> {
  const { rows } = await db.rawQuery(
    `WITH seen AS (
       UPDATE notifications SET read_at = :now, in_summary = false
       WHERE user_id = :userId AND read_at IS NULL AND ${PAGE} = :path
     )
     SELECT count(*) AS total FROM notifications
     WHERE user_id = :userId AND read_at IS NULL AND ${PAGE} <> :path AND ${VISIBLE}`,
    { now: new Date(), userId, path } as any
  )
  return Number(rows[0].total)
}

/** The path to go to, or null when the item is not (or no longer) theirs. */
export async function openItem(user: User, id: number): Promise<string | null> {
  const item = await Notification.query().where({ id, user_id: user.id }).whereRaw(VISIBLE).first()
  if (!item) return null
  if (!item.readAt) await item.merge({ readAt: DateTime.now(), inSummary: false }).save()
  return item.path
}

/** `upTo` is the newest they have seen: what came since stays unread. */
export async function markRead(user: User, upTo: number) {
  await Notification.query()
    .where('user_id', user.id)
    .whereNull('read_at')
    .where('id', '<=', upTo)
    .update({ read_at: new Date(), in_summary: false })
}

/* ---------------------------------------------------------------- choosing */

export async function choicesOf(userId: number): Promise<Choices> {
  const settings = await NotificationSetting.find(userId)
  return cleanChoices(settings?.choices ?? {})
}

/**
 * Changes what is in `changes` and nothing else. What waits for a summary and
 * is wanted only here from now on does not go out with it any more.
 */
export async function saveChoices(userId: number, changes: Choices, timeZone?: string | null) {
  await db.transaction(async (trx) => {
    const settings = await lockSettings(userId, trx)
    settings.choices = cleanChoices({ ...settings.choices, ...changes })
    if (timeZone) settings.timeZone = timeZone
    await settings.save()
    const quiet = KIND_KEYS.filter((kind) => wayOf(settings.choices, kind) === 'here')
    await Notification.query({ client: trx })
      .where({ user_id: userId, in_summary: true })
      .whereIn('mail', mailsOf(quiet))
      .update({ in_summary: false })
  })
}

/** Everything that would come with the summary is only here from now on. */
export async function stopSummary(userId: number) {
  const choices = await choicesOf(userId)
  const daily = KIND_KEYS.filter((kind) => wayOf(choices, kind) === 'daily')
  await saveChoices(userId, Object.fromEntries(daily.map((kind) => [kind, 'here'])))
}

export async function stopKind(userId: number, kind: NotificationKind) {
  await saveChoices(userId, { [kind]: 'here' })
}

/** The row, made if need be, and nobody else changes it until the commit. */
export async function lockSettings(userId: number, trx: TransactionClientContract) {
  await trx.rawQuery(
    `INSERT INTO notification_settings (user_id, choices, created_at) VALUES (?, '{}', ?)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId, new Date()] as any[]
  )
  return NotificationSetting.query({ client: trx })
    .where('user_id', userId)
    .forUpdate()
    .firstOrFail()
}

/* --------------------------------------------------------------- going away */

/**
 * Part of deleting a candidate's account, before the records go. Their own
 * items go with the account; these are the ones of the companies about them.
 * They would show nothing any more, but count.
 */
export async function forgetItemsAbout(candidateId: number, trx: TransactionClientContract) {
  await trx.rawQuery(
    `WITH mine AS (SELECT id, job_id FROM applications WHERE candidate_id = :candidateId),
          asked AS (SELECT id, company_id FROM contact_requests WHERE candidate_id = :candidateId)
     DELETE FROM notifications
     WHERE company_id IN (
         SELECT jobs.company_id FROM mine JOIN jobs ON jobs.id = mine.job_id
         UNION SELECT company_id FROM asked
       ) AND (
         (data->>'applicationId')::int IN (SELECT id FROM mine)
         OR (data->>'offerId')::int IN
           (SELECT offers.id FROM offers JOIN mine ON mine.id = offers.application_id)
         OR (data->>'talkId')::int IN
           (SELECT talks.id FROM talks JOIN mine ON mine.id = talks.application_id)
         OR (data->>'referralId')::int IN
           (SELECT referrals.id FROM referrals JOIN mine ON mine.id = referrals.application_id)
         OR (mail = 'look_again' AND (data->>'requestId')::int IN
           (SELECT look_again_requests.id FROM look_again_requests
            JOIN interviews ON interviews.id = look_again_requests.interview_id
            JOIN mine ON mine.id = interviews.application_id))
         OR (mail = 'contact_accepted' AND (data->>'requestId')::int IN (SELECT id FROM asked))
       )`,
    { candidateId }
  )
}

export async function deleteOldItems(now = DateTime.now()): Promise<number> {
  const [deleted] = await Notification.query()
    .where('created_at', '<', now.minus({ days: KEEP_ITEMS_DAYS }).toJSDate())
    .delete()
  return Number(deleted)
}
