import { TEAM_MAIL, type TeamMail } from './house.js'
import { dayIn, momentsAt } from './local_time.js'

/**
 * What people can choose about the news they get. Which email belongs to which
 * kind is in mail_kinds.ts.
 */

export const WAYS = {
  now: 'Email at once',
  daily: 'Daily summary',
  here: 'Only here',
} as const

export type Way = keyof typeof WAYS

export type KindFacts = {
  label: string
  about: string
  /** Who gets news of this kind. `both`: applicants and the team. */
  side: 'candidate' | 'company' | 'both'
  /** False when a day later is too late. */
  canWait: boolean
}

const team = (topic: TeamMail, label: string): KindFacts => ({
  label,
  about: `${TEAM_MAIL[topic]}.`,
  side: 'company',
  canWait: true,
})

/** The names are stored in choices and in links, so they stay. */
export const NOTIFICATION_KINDS = {
  moves: {
    label: 'Your applications',
    about: 'What a company decides, and its offers.',
    side: 'candidate',
    canWait: true,
  },
  invitations: {
    label: 'Invitations',
    about: 'Interviews, coding exercises, video questions, and times to pick for a talk.',
    side: 'candidate',
    canWait: true,
  },
  questions: {
    label: 'Your questions',
    about: 'Answers of a company to what you asked about an advert.',
    side: 'candidate',
    canWait: true,
  },
  requests: {
    label: 'Contact requests',
    about: 'Companies that found you in the talent pool.',
    side: 'candidate',
    canWait: true,
  },
  places: {
    label: 'Places in projects',
    about: 'A place for you, new dates, and the end of a place.',
    side: 'candidate',
    canWait: true,
  },
  own_work: {
    label: 'Your work as a contractor',
    about: 'Your terms, decisions about your hours, and weeks that are not submitted.',
    side: 'candidate',
    canWait: true,
  },
  applications: team('applications', 'Applications'),
  interviews: team('interviews', 'Interviews'),
  contacts: team('contacts', 'Talent pool'),
  work: team('work', 'Hours of contractors'),
  adverts: {
    ...team('adverts', 'Adverts'),
    about: 'Adverts that end soon, and questions about them.',
  },
  talks: {
    label: 'Talks',
    about:
      'Booked, moved or cancelled, and a reminder the day before. The file for your calendar comes only by email.',
    side: 'both',
    canWait: false,
  },
} as const satisfies Record<string, KindFacts>

export type NotificationKind = keyof typeof NOTIFICATION_KINDS

export const KIND_KEYS = Object.keys(NOTIFICATION_KINDS) as NotificationKind[]

export type Choices = Partial<Record<NotificationKind, Way>>

export const isKind = (value: unknown): value is NotificationKind =>
  typeof value === 'string' && Object.hasOwn(NOTIFICATION_KINDS, value)

export function waysFor(kind: NotificationKind): Way[] {
  return NOTIFICATION_KINDS[kind].canWait ? ['now', 'daily', 'here'] : ['now', 'here']
}

/** Whoever chose nothing, or something that is not offered any more, gets an email. */
export function wayOf(choices: Choices, kind: NotificationKind): Way {
  const way = choices[kind]
  return way && waysFor(kind).includes(way) ? way : 'now'
}

/** What is worth storing: known kinds, and only what differs from the default. */
export function cleanChoices(input: Record<string, unknown>): Choices {
  const choices: Choices = {}
  for (const kind of KIND_KEYS) {
    const way = wayOf(input as Choices, kind)
    if (way !== 'now') choices[kind] = way
  }
  return choices
}

/** The kinds somebody can choose for. An admin can work as a contractor, too. */
export function kindsFor(who: { applies: boolean; hires: boolean }): NotificationKind[] {
  return KIND_KEYS.filter((kind) => {
    const { side } = NOTIFICATION_KINDS[kind]
    return (side !== 'company' && who.applies) || (side !== 'candidate' && who.hires)
  })
}

/** "1 unread notification". */
export function unreadText(count: number) {
  return `${count} unread notification${count === 1 ? '' : 's'}`
}

/* ------------------------------------------------------------- the summary */

/** The summary leaves in the morning, by the clock of whoever gets it. */
export const SUMMARY_TIME = '08:00'

/** Items are deleted after this, read or not. */
export const KEEP_ITEMS_DAYS = 90

/**
 * The last time it was summary o'clock in this zone. What is older than that
 * goes into the summary now; what is newer waits for the next one.
 */
export function lastSummaryTime(now: Date, zone: string): Date {
  const at = (day: Date) => momentsAt(dayIn(zone, day), SUMMARY_TIME, zone)[0]
  const today = at(now)
  return today <= now ? today : at(new Date(today.getTime() - 86_400_000))
}
