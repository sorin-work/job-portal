import { OFFER_KEEP_YEARS } from './offer.js'
import { looksLikePdf } from './pdf.js'
import { addDays, weekday } from './weeks.js'

/**
 * What people with a place in a project do before the start: read a text,
 * sign one, pass a skill test, hand in a document, or tick something off.
 * Whether somebody is ready follows from the steps and is stored nowhere. It
 * starts nothing.
 */

export const STEP_KINDS = {
  read: 'Read a text',
  sign: 'Sign a text',
  test: 'Pass a skill test',
  document: 'Hand in a document',
  todo: 'Something to do',
} as const
export type StepKind = keyof typeof STEP_KINDS

export type TickedBy = 'person' | 'company'
export type DocumentStatus = 'waiting' | 'accepted' | 'refused'

export const STEP_LIMITS = {
  /** In one project. More would not fit into the table of forty people either. */
  steps: 12,
  title: 140,
  text: 20_000,
  note: 1000,
  reason: 500,
  name: 160,
  /** 10 MB, as the validator of the upload says too. */
  fileBytes: 10 * 1024 * 1024,
} as const

/** Texts whose changes matter to those who read or signed them already. */
export const isText = (kind: StepKind): kind is 'read' | 'sign' =>
  kind === 'read' || kind === 'sign'

export const SIGN_STATEMENT = 'I have read this text and I agree to it as it is shown here.'

/** An accepted file is there this long, for a company that needs it elsewhere. */
export const DOCUMENT_KEEP_DAYS = 30
/** After an account is gone; the same as for an accepted offer. */
export const AGREEMENT_KEEP_YEARS = OFFER_KEEP_YEARS

/**
 * Everything that was on the page, in the form it is kept and hashed in.
 * Written once, when somebody signs, and never worked out again.
 */
export type AgreementRecord = {
  format: 1
  step: number
  version: number
  company: string
  /** For whom the board's own company looks. */
  client: string | null
  project: string
  person: string
  title: string
  /** Rendered and sanitised. */
  html: string
  /** What stands next to the tick. */
  statement: string
}

/* ------------------------------------------------------------- who is where */

export type StepFacts = {
  id: number
  kind: StepKind
  tickedBy: TickedBy | null
  validFrom: number
}

/** What is known about one person, by the id of the step. */
export type PersonFacts = {
  waived: ReadonlySet<number>
  ticked: ReadonlySet<number>
  /** The latest revision they read or signed. */
  text: ReadonlyMap<number, number>
  documents: ReadonlyMap<number, DocumentStatus>
  /** Steps whose test they passed and show to companies. Nothing else about tests gets here. */
  shown: ReadonlySet<number>
}

/**
 * - `done`, and `waived` for "not needed from this person"
 * - `todo`: the person has it. For a test that is all there is to say: not
 *   taken, not passed and kept private look the same
 * - `again`: they read or signed an earlier text, and the team wants it again
 * - `refused`: the company did not accept their document
 * - `check`: the company has to look at their document
 * - `company`: something the company does
 */
export type StepState = 'done' | 'waived' | 'todo' | 'again' | 'refused' | 'check' | 'company'

export function stepState(step: StepFacts, facts: PersonFacts): StepState {
  const open = openState(step, facts)
  return open !== 'done' && facts.waived.has(step.id) ? 'waived' : open
}

function openState({ id, kind, tickedBy, validFrom }: StepFacts, facts: PersonFacts): StepState {
  switch (kind) {
    case 'read':
    case 'sign': {
      const revision = facts.text.get(id)
      if (revision === undefined) return 'todo'
      return revision >= validFrom ? 'done' : 'again'
    }
    case 'test':
      return facts.shown.has(id) ? 'done' : 'todo'
    case 'document': {
      const status = facts.documents.get(id)
      if (!status) return 'todo'
      return ({ waiting: 'check', accepted: 'done', refused: 'refused' } as const)[status]
    }
    case 'todo':
      if (facts.ticked.has(id)) return 'done'
      return tickedBy === 'company' ? 'company' : 'todo'
  }
}

/** The person's own part of it. */
export const isWithPerson = (state: StepState) =>
  state === 'todo' || state === 'again' || state === 'refused'

export const isSettled = (state: StepState) => state === 'done' || state === 'waived'

export type Progress = {
  states: StepState[]
  /** Everything is done. Without steps there is nothing to be ready with. */
  ready: boolean
  settled: number
  /** Ids of the steps that wait for the person. */
  withPerson: number[]
  /**
   * The company has something to do: a document to look at, or its own part
   * once the person is through with theirs. Not before, or everybody would
   * wait for the company from the first day.
   */
  waitsForCompany: boolean
}

export function progress(steps: StepFacts[], facts: PersonFacts): Progress {
  const states = steps.map((step) => stepState(step, facts))
  const withPerson = steps.filter((_, index) => isWithPerson(states[index])).map(({ id }) => id)
  const settled = states.filter(isSettled).length
  return {
    states,
    ready: steps.length > 0 && settled === steps.length,
    settled,
    withPerson,
    waitsForCompany: states.includes('check') || (!withPerson.length && states.includes('company')),
  }
}

/** For the team. */
export const TEAM_STEP_LABELS: Record<StepState, string> = {
  done: 'Done',
  waived: 'Not needed',
  todo: 'Not done yet',
  again: 'Has the new text to go through',
  refused: 'Has to hand in another document',
  check: 'Document to check',
  company: 'For you to do',
}

export const MY_STEP_LABELS: Record<StepState, string> = {
  done: 'Done',
  waived: 'Not needed from you',
  todo: 'To do',
  again: 'The text has changed: please go through it again',
  refused: 'Not accepted: please hand in another one',
  check: 'The company is checking it',
  company: 'The company does this',
}

/** Which people the table shows. */
export const START_FILTERS = {
  all: 'Everybody',
  waiting: 'Waiting for us',
  open: 'Waiting for them',
  ready: 'Ready',
} as const
export type StartFilter = keyof typeof START_FILTERS

export function fits(filter: StartFilter, one: Progress) {
  if (filter === 'waiting') return one.waitsForCompany
  if (filter === 'open') return one.withPerson.length > 0
  return filter === 'all' || one.ready
}

/* -------------------------------------------------------------- reminders */

const DAY = 86_400_000

export const REMINDERS = {
  /** Days between two emails, over all projects of somebody. */
  every: 7,
  /** Days until something that was asked for is late. */
  late: 7,
  /** When the first day is near, it is late sooner. */
  near: 7,
  lateWhenNear: 2,
  /** In a row without anything done after them. Then it is for people to talk. */
  most: 4,
  /** On working days, by the clock of the person. */
  from: 9,
  until: 17,
} as const

export function isReminderTime({ day, hour }: { day: string; hour: number }) {
  return weekday(day) <= 5 && hour >= REMINDERS.from && hour < REMINDERS.until
}

/** Whether something asked for at `since` is late on `today`, with work from `startsOn` on. */
export function isLate(asked: { since: Date; startsOn: string }, now: Date, today: string) {
  const days = (now.getTime() - asked.since.getTime()) / DAY
  if (days >= REMINDERS.late) return true
  return days >= REMINDERS.lateWhenNear && asked.startsOn <= addDays(today, REMINDERS.near)
}

/** Whether the last reminder allows another one. `latest` is when something was last asked for. */
export function mayRemind(
  last: { sentAt: Date; unheard: number } | null,
  latest: Date,
  now: Date
): boolean {
  if (!last) return true
  if (now.getTime() - last.sentAt.getTime() < REMINDERS.every * DAY) return false
  return last.unheard < REMINDERS.most || latest > last.sentAt
}

/* -------------------------------------------------------------- documents */

export const DOCUMENT_TYPES = {
  pdf: { label: 'PDF', contentType: 'application/pdf' },
  jpg: { label: 'JPEG', contentType: 'image/jpeg' },
  png: { label: 'PNG', contentType: 'image/png' },
} as const
export type DocumentType = keyof typeof DOCUMENT_TYPES

const JPEG = [0xff, 0xd8, 0xff]
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** What a file is by its first bytes, whatever its name says. Null for anything else. */
export function documentType(head: Uint8Array): DocumentType | null {
  const starts = (magic: number[]) => magic.every((byte, index) => head[index] === byte)
  if (looksLikePdf(head)) return 'pdf'
  if (starts(JPEG)) return 'jpg'
  return starts(PNG) ? 'png' : null
}

/** The name as sent, safe for a header and a page, with the ending that is true. */
export function documentName(name: string, type: DocumentType) {
  const base = (name.split(/[\\/]/).pop() ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f"]/g, '')
    .replace(/\.(pdf|jpe?g|png)$/i, '')
    .trim()
    .slice(0, 120)
  return `${base || 'document'}.${type}`
}

/** "420 KB", "1.4 MB" */
export function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Next to the form of a document step, always. */
export const NO_IDENTITY_DOCUMENTS =
  'Do not ask for a passport, an identity card or a driving licence.'

/** Whether the words of a step sound like one of those. Only to point at it. */
export function soundsLikeIdentity(text: string) {
  return /\b(passports?|(id|identity|identification)[ -]?(cards?|documents?|papers?|proof)|proof of identity|driv(ing|er'?s?) licen[cs]es?|residence permits?|personalausweis|reisepass|carte d['’]identit[eé]|dni)\b/i.test(
    text
  )
}
