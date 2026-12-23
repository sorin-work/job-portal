/**
 * The public API and the webhooks, as far as they need no database. Names in
 * here are part of what we promise to other people's programs: add to them,
 * and do not change or remove any. docs/public-api.md is for its users.
 */

/* ------------------------------------------------------------------ tokens */

export const API_SCOPES = {
  'jobs:read': 'Read adverts',
  'applications:read': 'Read applications, with contact details and answers',
  'cvs:read': 'Download CVs',
  'work:write': 'Send in work of a project, to be checked. This one writes, the others only read',
} as const
export type ApiScope = keyof typeof API_SCOPES
export const API_SCOPE_KEYS = Object.keys(API_SCOPES) as ApiScope[]

/** Tokens of one company that work at the same time. */
export const API_TOKENS_MAX = 20
export const API_REQUESTS_PER_MINUTE = 120

/** So that people and programs that look for leaked secrets recognise one. */
export const TOKEN_PREFIX = 'jobportal_'
export const HANDLE_LENGTH = 12
export const SECRET_LENGTH = 40

const TOKEN = new RegExp(
  `^${TOKEN_PREFIX}([A-Za-z0-9]{${HANDLE_LENGTH}})([A-Za-z0-9]{${SECRET_LENGTH}})$`
)

/** The part that finds a token in the table, or null when it is none of ours. */
export function handleOf(token: string): string | null {
  return TOKEN.exec(token)?.[1] ?? null
}

/** The token in an Authorization header, whatever it is. */
export function bearerToken(header: string | undefined): string | null {
  return /^Bearer +(\S+) *$/i.exec(header ?? '')?.[1] ?? null
}

const TOKEN_PARAMETERS = ['token', 'access_token', 'api_token', 'api_key', 'apikey', 'key']

/**
 * Whether somebody put a token into the address. Addresses end up in logs
 * and histories, so such a request is refused even with a good token.
 */
export function tokenInQuery(query: Record<string, unknown>): boolean {
  return Object.entries(query).some(
    ([name, value]) =>
      TOKEN_PARAMETERS.includes(name.toLowerCase()) ||
      JSON.stringify(value ?? '').includes(TOKEN_PREFIX)
  )
}

/**
 * `maker_left`: whoever made it knows it, so it stops when they are no owner
 * of the company any more.
 */
export type TokenState = 'active' | 'revoked' | 'expired' | 'maker_left'

export function tokenState(
  token: { revokedAt: Date | null; expiresAt: Date | null; makerIsOwner: boolean },
  now = new Date()
): TokenState {
  if (token.revokedAt) return 'revoked'
  if (token.expiresAt && token.expiresAt <= now) return 'expired'
  return token.makerIsOwner ? 'active' : 'maker_left'
}

/** A token chosen to end on a day works until that day is over, in UTC. */
export function endOfDay(day: string): Date {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date
}

/* ------------------------------------------------------------------- lists */

export const PAGE_SIZE = { default: 50, max: 100 } as const

/** Points behind a record. Nobody outside is meant to look into it. */
export function toCursor(id: number): string {
  return `c${id.toString(36)}`
}

export function fromCursor(cursor: string): number | null {
  if (!/^c[1-9a-z][0-9a-z]{0,5}$/.test(cursor)) return null
  return parseId(String(Number.parseInt(cursor.slice(1), 36)))
}

/** Null for what cannot be the id of anything, before the database trips over it. */
export function parseId(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value)) return null
  const id = Number(value)
  return id <= 2_147_483_647 ? id : null
}

/* ---------------------------------------------------------------- webhooks */

/** What an address can ask for. */
export const CHOSEN_EVENTS = {
  'application.received': 'Somebody applied',
  'application.moved': 'An application moved to another stage',
  'application.withdrawn': 'A candidate withdrew an application',
  'interview.finished': 'A written interview is over',
} as const
export type ChosenEvent = keyof typeof CHOSEN_EVENTS
export const CHOSEN_EVENT_KEYS = Object.keys(CHOSEN_EVENTS) as ChosenEvent[]

/**
 * Not a choice: whoever takes copies has to hear when one must go. It is also
 * kept for an address that is switched off, and sent when it is on again.
 */
export const ERASED = 'application.erased'
export const TEST = 'webhook.test'
export type WebhookEvent = ChosenEvent | typeof ERASED | typeof TEST

export const EVENT_LABELS: Record<WebhookEvent, string> = {
  ...CHOSEN_EVENTS,
  [ERASED]: 'A candidate deleted their account: delete your copy',
  [TEST]: 'Test',
}

export type DeliveryState = 'waiting' | 'delivered' | 'failed'

/** Why a try came to nothing. In the log, instead of what the server said. */
export const DELIVERY_ERRORS = {
  status: 'It did not answer with a 2xx status',
  timeout: 'No answer in time',
  unreachable: 'Could not connect',
  address: 'The address does not lead to a public server',
  too_large: 'The answer was too large',
  held: 'Not tried, because the address had just not answered or asked us to wait',
  grouped: 'Waits for a moment, to go out together with others',
  off: 'Not sent, because the webhook was off',
  suspended: 'Not sent, because the company was suspended or had nobody left',
  secret: 'The secret cannot be read any more. Make a new one',
  lost: 'The sending was interrupted',
  sealed: 'The address cannot be read any more. Enter it again',
  no_person: 'Not sent, because the candidate has deleted their account',
} as const
export type DeliveryError = keyof typeof DELIVERY_ERRORS

/** Who switched it off: an owner, we after days of failures, or we because it is gone for good. */
export type WebhookOff = 'owner' | 'failing' | 'gone'

export const WEBHOOKS_MAX = 10
export const WEBHOOK_TIMEOUT_SECONDS = 10
export const WEBHOOK_ANSWER_MAX_BYTES = 64 * 1024
/** Minutes between the tries: eight of them in just under two days. */
export const WEBHOOK_RETRIES = [1, 5, 30, 120, 360, 720, 1440]
/** An address that accepted nothing for this long is switched off. */
export const WEBHOOK_OFF_AFTER_DAYS = 3
/** After a timeout, so that one slow server does not keep the others waiting. */
export const WEBHOOK_HOLD_SECONDS = 50
export const DELIVERIES_KEPT_DAYS = 30
export const OLD_SECRET_HOURS = 24

/**
 * The body of a delivery. Ids and little else: a body can end up in the log
 * of a server, and what a candidate wrote should not.
 */
export function eventBody(event: {
  id: string
  type: WebhookEvent
  at: Date
  data: Record<string, number>
}): string {
  return JSON.stringify({
    id: event.id,
    type: event.type,
    created_at: event.at.toISOString(),
    data: event.data,
  })
}
