import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import encryption from '@adonisjs/core/services/encryption'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Interview from '#models/interview'
import Webhook from '#models/webhook'
import WebhookDelivery from '#models/webhook_delivery'
import { ownersOf } from '#mails/llm_budget_notification'
import WebhookOffNotification from '#mails/webhook_off_notification'
import { pauseAfter } from '#domain/background_jobs'
import { GROUP_SECONDS, isGoneForGood, secondsToWait } from '#domain/chat'
import {
  DELIVERIES_KEPT_DAYS,
  ERASED,
  OLD_SECRET_HOURS,
  TEST,
  WEBHOOK_ANSWER_MAX_BYTES,
  WEBHOOK_HOLD_SECONDS,
  WEBHOOK_OFF_AFTER_DAYS,
  WEBHOOK_RETRIES,
  WEBHOOK_TIMEOUT_SECONDS,
  eventBody,
  type ChosenEvent,
  type DeliveryError,
} from '#domain/public_api'
import { bringForward, defineJob, type JobRun } from '#services/background/queue'
import { isChat, newsBody, openAddress, testBody, type ChatWebhook } from '#services/chat_service'
import { peopleOf } from '#services/company_people'
import { SafeFetchError, safeFetch } from '#services/safe_fetch'

/**
 * Tells a company's own systems what happened to its applications, and its
 * team in Slack or Microsoft Teams. The delivery is stored in the transaction
 * of the change and sent by the queue. docs/public-api.md says what programs
 * can rely on, docs/slack-and-teams.md what is different for a chat.
 */

/* ----------------------------------------------------------------- secrets */

const SECRET = 'webhook_secret'
const SECRET_PREFIX = 'whsec_'

/** For the owner now, and encrypted for the row. */
export function makeSecret() {
  const secret = SECRET_PREFIX + randomBytes(32).toString('base64')
  return { secret, sealed: encryption.encrypt(secret, undefined, SECRET) }
}

/**
 * As the "Standard Webhooks" describe it (standardwebhooks.com), so that
 * receivers can use a library: the id, the time and the body, joined by dots.
 */
export function signature(secret: string, id: string, timestamp: number, body: string) {
  const key = Buffer.from(secret.slice(SECRET_PREFIX.length), 'base64')
  const hash = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')
  return `v1,${hash}`
}

/** The new one first, and for a day the one before. Empty when the app key has changed. */
function secretsOf(webhook: Webhook): string[] {
  const old = webhook.oldSecretUntil && webhook.oldSecretUntil > DateTime.now()
  return [webhook.secret, old ? webhook.oldSecret : null]
    .map((sealed) => sealed && encryption.decrypt<string>(sealed, SECRET))
    .filter((secret) => !!secret) as string[]
}

/** The old one signs along for a day, so that the receiver can change in peace. */
export async function changeSecret(webhook: Webhook) {
  const { secret, sealed } = makeSecret()
  await webhook
    .merge({
      oldSecret: webhook.secret,
      oldSecretUntil: DateTime.now().plus({ hours: OLD_SECRET_HOURS }),
      secret: sealed,
    })
    .save()
  return secret
}

/* --------------------------------------------------------------- recording */

const keyOf = (deliveryId: number) => `webhook:${deliveryId}`

/**
 * Something happened to these applications. Belongs into the transaction of
 * the change: without its commit nobody hears of it, and with it somebody
 * will. Costs one query when the companies have no webhooks.
 *
 * The rows are locked against being deleted, or an owner who removes a webhook
 * in this moment would make somebody's application fail.
 *
 * Only programs: what goes to a chat is chosen in chat_news.ts.
 */
export async function recordApplicationEvent(
  type: ChosenEvent | typeof ERASED,
  applicationIds: number | number[],
  trx: TransactionClientContract
) {
  const ids = [applicationIds].flat()
  if (!ids.length) return
  const { rows } = await trx.rawQuery(
    `SELECT applications.id AS application_id, jobs.id AS job_id, jobs.company_id,
            webhooks.id AS webhook_id, webhooks.off_at, companies.suspended_at
     FROM applications
     JOIN jobs ON jobs.id = applications.job_id
     JOIN companies ON companies.id = jobs.company_id
     JOIN webhooks ON webhooks.company_id = jobs.company_id
     WHERE applications.id = ANY(:ids)
       AND webhooks.service = 'program'
       AND (:type = :erased OR (:type = ANY(webhooks.events) AND webhooks.off_at IS NULL))
     ORDER BY webhooks.id, applications.id
     FOR KEY SHARE OF webhooks`,
    { ids, type, erased: ERASED } as any
  )
  await storeDeliveries(type, rows, trx)
}

export type Hearing = {
  application_id: number
  job_id: number
  company_id: number
  webhook_id: number
  off_at: Date | null
  suspended_at: Date | null
}

/** One delivery with its job for each address, unless nobody could look after it. */
export async function storeDeliveries(
  type: ChosenEvent | typeof ERASED,
  rows: Hearing[],
  trx: TransactionClientContract
) {
  const events = new Map<number, string>()
  const deserted = new Map<number, boolean>()
  for (const row of rows) {
    if (type !== ERASED) {
      if (row.suspended_at) continue
      if (!deserted.has(row.company_id)) {
        const people = await peopleOf(row.company_id, trx)
        deserted.set(row.company_id, people.length === 0)
      }
      if (deserted.get(row.company_id)) continue
    }
    const eventId = events.get(row.application_id) ?? randomUUID()
    events.set(row.application_id, eventId)
    const delivery = await WebhookDelivery.create(
      {
        webhookId: row.webhook_id,
        eventId,
        eventType: type,
        data: { application_id: row.application_id, job_id: row.job_id },
        // Kept for when it is on again, see tidyWebhooks.
        ...(row.off_at ? { state: 'failed', error: 'off' } : { state: 'waiting' }),
      },
      { client: trx }
    )
    if (!row.off_at) await queue(delivery, trx)
  }
}

/** Only for the interview of an application: no company waits for a general one. */
export async function recordInterviewEnd(interview: Interview, trx: TransactionClientContract) {
  if (interview.applicationId) {
    await recordApplicationEvent('interview.finished', interview.applicationId, trx)
  }
}

export async function sendTest(webhook: Webhook) {
  await db.transaction(async (trx) => {
    const delivery = await WebhookDelivery.create(
      {
        webhookId: webhook.id,
        eventId: randomUUID(),
        eventType: TEST,
        data: {},
        state: 'waiting',
      },
      { client: trx }
    )
    await queue(delivery, trx)
  })
}

/** Once more, with the same id. One that waits for its next try goes now. */
export async function sendAgain(delivery: WebhookDelivery, client?: TransactionClientContract) {
  await (client ?? db).transaction(async (trx) => {
    await delivery.useTransaction(trx).merge({ state: 'waiting', error: null }).save()
    if (!(await queue(delivery, trx))) await bringForward(keyOf(delivery.id), trx)
  })
}

function queue(delivery: WebhookDelivery, trx: TransactionClientContract) {
  return webhookJob.add({ deliveryId: delivery.id }, { client: trx, key: keyOf(delivery.id) })
}

/* ----------------------------------------------------------------- sending */

/** What tests replace, to have a server on this machine to talk to. */
let send = safeFetch
export function setWebhookFetch(standIn: typeof safeFetch | null) {
  send = standIn ?? safeFetch
}

/** Makes the queue try again. The code is all that gets into its log. */
class NotDelivered extends Error {
  constructor(readonly code: string) {
    super('The webhook was not delivered')
  }
}

export const webhookJob = defineJob<{ deliveryId: number }>('webhook', {
  retryAfter: WEBHOOK_RETRIES,
  // Its own lane: a slow receiver must not hold up the emails.
  lane: { name: 'webhooks', limit: 5 },
  run: ({ deliveryId }, job) => deliver(deliveryId, job),
})

type Outcome = {
  error: DeliveryError | null
  status: number | null
  /** Seconds the server asked us to wait. */
  wait: number | null
  /** It said that it will never work again. */
  gone: boolean
}

type Parcel = {
  url: string
  headers: Record<string, string>
  body: string
  /** What it tells about: one event, or for a chat all that has come up. */
  deliveries: WebhookDelivery[]
}

/** Why there is nothing to send: for good, or for the moment. */
type Unsent = { never: DeliveryError } | { later: 'held' | 'grouped' } | { done: true }

async function deliver(id: number, job: JobRun) {
  const delivery = await WebhookDelivery.query()
    .where('id', id)
    .preload('webhook', (query) => query.preload('company'))
    .first()
  if (delivery?.state !== 'waiting') return 'gone'
  const { webhook, eventType } = delivery

  const giveUp = async (error: DeliveryError) => {
    // Without the time, a deletion would be tried again at every round of the scheduler.
    await note([delivery], {
      state: 'failed',
      error,
      ...(error === 'secret' ? { last_attempt_at: new Date() } : {}),
    })
    return error
  }
  if (webhook.offAt) return giveUp('off')
  // Asking a suspended company to delete something is still right.
  if (eventType !== ERASED && (await isQuiet(webhook))) return giveUp('suspended')

  // A test is somebody at the page, who can press the button again.
  const last = eventType === TEST || pauseAfter(WEBHOOK_RETRIES, job.attempt) === null
  const parcel = isChat(webhook) ? await packChat(delivery, webhook) : packEvent(delivery, last)
  if ('done' in parcel) return 'gone'
  if ('never' in parcel) return giveUp(parcel.never)
  if ('later' in parcel) {
    if (last) return giveUp(parcel.later)
    await note([delivery], { error: parcel.later })
    throw new NotDelivered(parcel.later)
  }

  const started = performance.now()
  const { error, status, wait, gone } = await attempt(webhook, parcel)
  const columns = {
    last_attempt_at: new Date(),
    duration_ms: Math.round(performance.now() - started),
    response_status: status,
    error,
    ...(error ? {} : { state: 'delivered', delivered_at: new Date() }),
  }
  await note(parcel.deliveries, columns, 1)
  if (wait) await holdBack(webhook, wait)
  if (!error) {
    await noteSuccess(webhook)
    return 'sent'
  }

  const off = eventType !== TEST && (await noteFailure(webhook, error, gone))
  if (last || off) {
    // With the address off, nothing that went along has to be tried either.
    await note(off ? parcel.deliveries : [delivery], { state: 'failed' })
    return off ? 'switched_off' : 'failed'
  }
  throw new NotDelivered(status ? `HTTP_${status}` : error)
}

/** What became of deliveries that wait. One that is over by now stays as it is. */
async function note(deliveries: WebhookDelivery[], columns: Record<string, unknown>, tries = 0) {
  await db
    .from('webhook_deliveries')
    .whereIn(
      'id',
      deliveries.map(({ id }) => id)
    )
    .where('state', 'waiting')
    .increment('attempts', tries)
    .update(columns)
}

/** Nobody could look after it: the company is suspended, or its last member left. */
async function isQuiet({ company }: Webhook) {
  if (company.isSuspended) return true
  const people = await peopleOf(company.id)
  return people.length === 0
}

const isAhead = (time: DateTime | null) => !!time && time > DateTime.now()

/** For a program: one event, signed. */
function packEvent(delivery: WebhookDelivery, last: boolean): Parcel | Unsent {
  const { webhook, eventId, eventType, createdAt, data } = delivery
  const secrets = secretsOf(webhook)
  if (!secrets.length) return { never: 'secret' }
  if (!last && isAhead(webhook.heldUntil)) return { later: 'held' }

  const body = eventBody({ id: eventId, type: eventType, at: createdAt.toJSDate(), data })
  // Of this try and not of the event: receivers refuse what is old.
  const timestamp = Math.floor(Date.now() / 1000)
  return {
    url: webhook.url,
    headers: {
      'webhook-id': eventId,
      'webhook-timestamp': String(timestamp),
      'webhook-signature': secrets
        .map((secret) => signature(secret, eventId, timestamp, body))
        .join(' '),
    },
    body,
    deliveries: [delivery],
  }
}

/**
 * For a chat: one message about everything that waits for this address. Then a
 * minute passes until the next one. Each event has a delivery and a job of its
 * own, so nothing gets lost: the first job sends for all, and the others find
 * that theirs is delivered, or wait for the next message.
 */
async function packChat(delivery: WebhookDelivery, webhook: ChatWebhook): Promise<Parcel | Unsent> {
  const url = openAddress(webhook)
  if (!url) return { never: 'sealed' }
  const isTest = delivery.eventType === TEST

  const taken = await db.transaction(async (trx): Promise<WebhookDelivery[] | Unsent> => {
    // Two workers must not write about the same people.
    const now = await Webhook.query({ client: trx }).where('id', webhook.id).forUpdate().first()
    if (!now) return { done: true }
    if (isAhead(now.heldUntil)) return { later: 'held' }
    if (isTest) return [delivery]
    if (isAhead(now.groupedUntil)) return { later: 'grouped' }
    const waiting = await WebhookDelivery.query({ client: trx })
      .where({ webhook_id: webhook.id, state: 'waiting' })
      .whereNot('event_type', TEST)
      .orderBy('id')
    // Somebody else's message had it, a moment ago.
    if (!waiting.some(({ id }) => id === delivery.id)) return { done: true }
    // Longer than a request may take, so it also keeps others out during ours.
    now.groupedUntil = DateTime.now().plus({ seconds: GROUP_SECONDS })
    await now.save()
    return waiting
  })
  if (!Array.isArray(taken)) return taken
  if (isTest) return { url, headers: {}, body: testBody(webhook), deliveries: taken }

  const { body, gone } = await newsBody(webhook, taken)
  await note(gone, { state: 'failed', error: 'no_person' })
  if (!body) {
    await db.from('webhooks').where('id', webhook.id).update({ grouped_until: null })
    return { done: true }
  }
  return { url, headers: {}, body, deliveries: taken.filter((one) => !gone.includes(one)) }
}

async function attempt(webhook: Webhook, { url, headers, body }: Parcel): Promise<Outcome> {
  try {
    const answer = await send(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'job-portal-webhooks/1',
        ...headers,
      },
      body,
      timeoutMs: WEBHOOK_TIMEOUT_SECONDS * 1000,
      maxBytes: WEBHOOK_ANSWER_MAX_BYTES,
    })
    const { status } = answer
    return {
      status,
      error: status >= 200 && status < 300 ? null : 'status',
      wait: [429, 503].includes(status) ? secondsToWait(answer.headers.get('retry-after')) : null,
      gone: isChat(webhook) && isGoneForGood(webhook.service, status, answer.text),
    }
  } catch (error) {
    if (!(error instanceof SafeFetchError)) throw error
    return { status: null, error: error.reason, wait: null, gone: false }
  }
}

/* ------------------------------------------------------------- the address */

/**
 * Never shorter than what somebody else was told a moment ago, and not for an
 * address that was entered while the old one answered.
 */
async function holdBack(webhook: Webhook, seconds: number) {
  const until = DateTime.now().plus({ seconds }).toJSDate()
  await db.rawQuery(
    `UPDATE webhooks SET held_until = GREATEST(held_until, :until)
     WHERE id = :id AND secret = :secret`,
    { until, id: webhook.id, secret: webhook.secret } as any
  )
}

async function noteSuccess(webhook: Webhook) {
  if (!webhook.failingSince && !webhook.heldUntil) return
  await db
    .from('webhooks')
    .where('id', webhook.id)
    .update({ failing_since: null, held_until: null })
}

/**
 * True when this was one failure too many and the webhook is off now. The
 * owners hear of it once, whichever of several deliveries gets here first.
 */
async function noteFailure(
  webhook: Webhook,
  error: DeliveryError,
  gone: boolean
): Promise<boolean> {
  const now = DateTime.now()
  return db.transaction(async (trx) => {
    const row = await trx
      .from('webhooks')
      .where('id', webhook.id)
      .forUpdate()
      .select('failing_since', 'off_at', 'secret')
      .first()
    if (!row) return false
    if (row.off_at) return true
    // A new address was entered meanwhile, and has done nothing wrong.
    if (row.secret !== webhook.secret) return false
    const since: Date = row.failing_since ?? now.toJSDate()
    const off = gone || since <= now.minus({ days: WEBHOOK_OFF_AFTER_DAYS }).toJSDate()
    await trx
      .from('webhooks')
      .where('id', webhook.id)
      .update({
        failing_since: since,
        ...(error === 'timeout'
          ? { held_until: now.plus({ seconds: WEBHOOK_HOLD_SECONDS }).toJSDate() }
          : {}),
        ...(off ? { off_at: now.toJSDate(), off_reason: gone ? 'gone' : 'failing' } : {}),
      })
    if (off) {
      const owners = await ownersOf(webhook.companyId)
      if (owners.length) {
        await mail.sendLater(new WebhookOffNotification(owners, webhook), { client: trx })
      }
    }
    return off
  })
}

export async function switchOff(webhook: Webhook) {
  await webhook.merge({ offAt: DateTime.now(), offReason: 'owner' }).save()
}

/** Starts with a clean slate, and with the deletions it has missed. */
export async function switchOn(webhook: Webhook) {
  await webhook.merge({ offAt: null, offReason: null, failingSince: null, heldUntil: null }).save()
  await sendMissedErasures(webhook.id)
}

/* ------------------------------------------------------------ by the clock */

/**
 * An erased application that a receiver has not heard of is tried again once
 * a day for as long as there is the webhook: a copy of somebody's data depends
 * on it.
 */
async function sendMissedErasures(webhookId?: number) {
  const query = WebhookDelivery.query()
    .where({ event_type: ERASED, state: 'failed' })
    .whereHas('webhook', (webhook) => webhook.whereNull('off_at'))
    .orderBy('id')
    .limit(1000)
  if (webhookId) query.where('webhook_id', webhookId)
  else {
    query.where((due) =>
      due
        .whereNull('last_attempt_at')
        .orWhere('last_attempt_at', '<', DateTime.now().minus({ days: 1 }).toJSDate())
    )
  }
  const missed = await query
  for (const delivery of missed) await sendAgain(delivery)
  return missed.length
}

/** The scheduler calls this at every round. */
export async function tidyWebhooks() {
  const now = DateTime.now()
  await db
    .from('webhook_deliveries')
    .where('created_at', '<', now.minus({ days: DELIVERIES_KEPT_DAYS }).toJSDate())
    .whereNot((missed) => missed.where('event_type', ERASED).whereNot('state', 'delivered'))
    .delete()
  await db
    .from('webhooks')
    .where('old_secret_until', '<', now.toJSDate())
    .update({ old_secret: null, old_secret_until: null })
  // The queue gave up on a job whose worker kept dying, and nobody said so here.
  await db.rawQuery(
    `UPDATE webhook_deliveries SET state = 'failed', error = 'lost'
     WHERE state = 'waiting' AND NOT EXISTS (
       SELECT 1 FROM background_jobs
       WHERE key = 'webhook:' || webhook_deliveries.id AND status IN ('waiting', 'running')
     )`
  )
  return sendMissedErasures()
}
