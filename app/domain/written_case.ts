/**
 * The rules of a case: something to read, a task and a time, answered in
 * writing or with a file. People read the answer next to a list of what a good
 * one shows. The clock, the invitation and the breaks are those of a coding
 * exercise; there is no result, and no number for the whole.
 */

import { cleanText } from './coding.js'
import {
  ABANDONED_AFTER_HOURS,
  GRACE_SECONDS,
  INVITATION_DAYS,
  type InterviewBlock,
  type InterviewTopic,
} from './interview.js'
import { cleanPdfName } from './pdf.js'
import { SCORE_MEANINGS, type Score } from './scorecard.js'

export { ABANDONED_AFTER_HOURS, GRACE_SECONDS, INVITATION_DAYS, cleanText }

/** Longer than two hours is work, and work is paid. */
export const CASE_MINUTES = { min: 15, max: 120, default: 60 }
export const CASE_TITLE_MAX = 120
export const CASE_TEXT_MAX = 10_000
export const CASE_POINTS = { min: 1, max: 8 }
export const POINT_TITLE_MAX = 160
export const POINT_TEXT_MAX = 500

/** All of them have to be read within the time as well, and by a model with every point. */
export const CASE_DOCUMENTS_MAX = 5
export const DOCUMENT_TITLE_MAX = 120
export const DOCUMENT_TEXT_MAX = 10_000

/** About seven pages. Nobody writes more in two hours that somebody wants to read. */
export const CASE_ANSWER_MAX = 20_000
/** For a document and for an answer. */
export const CASE_FILE_MEGABYTES = 10
export const LEVEL_REASON_MAX = 500

/**
 * Which version of the explanation before the start a candidate agreed to, as
 * for interviews. Raise it when the page says something new about what happens
 * to the answer. Whether a model may suggest anything is not part of it: that
 * differs from case to case and is stored next to it.
 */
export const CASE_TERMS = 1

/**
 * Which version of the instructions a suggestion was made with. Raise it with
 * every change of case_prompt.ts that a model can notice.
 */
export const CASE_INSTRUCTIONS = 1

/**
 * A file is a PDF or it is refused. Office files can carry macros and load
 * things from elsewhere, and nobody here can tell a harmless one from another.
 * Text can be pasted instead.
 */
export const DOCUMENT_KINDS = { pdf: 'PDF', text: 'Text' } as const
export type DocumentKind = keyof typeof DOCUMENT_KINDS

/** What an attempt keeps of a document. Documents never change, they are replaced. */
export type DocumentCopy = { id: number; title: string; kind: DocumentKind }

/** What an attempt keeps of the case when it starts. */
export type CaseCopy = {
  title: string
  /** Markdown, like the text of an advert. */
  text: string
  minutes: number
  /** What a good answer shows. The candidate is told that there is a list, not what is on it. */
  points: InterviewTopic[]
  documents: DocumentCopy[]
}

export const DEFAULT_CASE: Omit<CaseCopy, 'documents'> = {
  title: 'Answering a customer who is angry',
  text: `A customer writes that a parcel arrived broken, for the second time.

1. Write the answer you would send to the customer.
2. Write down in a few points what you would do inside the company, and why.

There is no single right answer. Say what you assume where something is not in the documents.`,
  minutes: CASE_MINUTES.default,
  points: [
    {
      title: 'Speaks to the customer about what went wrong',
      lookFor: 'Names the second time, and says what happens next and by when.',
    },
    {
      title: 'Looks for the cause',
      lookFor: 'Not only another parcel, but why it broke twice.',
    },
  ],
}

/**
 * - `invited`: not started, or never started once `expires_at` has passed
 * - `active`: from the consent to the end
 * - `finished`: over, see the end reason
 * - `declined`: the candidate asked to show their work in another way
 */
export type CaseStatus = 'invited' | 'active' | 'finished' | 'declined'
export type CaseEnd = 'handed_in' | 'time' | 'abandoned'

export const CASE_ENDS: Record<CaseEnd, string> = {
  handed_in: 'Handed in by the candidate.',
  time: 'The time ran out. This is the answer as it was then.',
  abandoned: 'The candidate did not come back to finish it.',
}

/** Those left out are for what a model costs and for what no company asked for. */
export type CaseBlock = Exclude<InterviewBlock, 'not_offered' | 'paused' | 'unavailable'>

/** Why a candidate cannot go on right now. The rules are those of the interviews. */
export const CASE_BLOCKS: Record<CaseBlock, string> = {
  closed: 'This application is closed, so its case is too.',
  hold: 'This case is on hold. What you wrote is saved, please come back later.',
  off: 'The company is not sending out this case at the moment.',
}

/** An invitation that ran out, or a case that ended without being handed in. */
export function canSendAgain(
  attempt: { status: CaseStatus; endReason: CaseEnd | null; expiresAt: Date },
  now: Date
) {
  if (attempt.status === 'invited') return attempt.expiresAt <= now
  return attempt.status === 'finished' && attempt.endReason !== 'handed_in'
}

/* ------------------------------------------------------------ another way */

/**
 * What a company can answer to somebody who would rather show their work in
 * another way, besides offering a talk: it is in touch already, or it has to be
 * the case.
 */
export const WAY_ANSWERS = ['contacted', 'case'] as const
export type WayAnswer = (typeof WAY_ANSWERS)[number]

/* ------------------------------------------------- reading and suggesting */

/** The scale is that of the scorecards, about one answer instead of several. */
export const LEVEL_MEANINGS: Record<Score, string> = {
  ...SCORE_MEANINGS,
  1: 'the answer shows that this is missing',
}

/** Why no model suggests anything for this answer. */
export type SuggestionBlock =
  'not_finished' | 'closed' | 'hold' | 'off' | 'not_told' | 'nothing_handed_in'

export const SUGGESTION_BLOCKS: Record<SuggestionBlock, string> = {
  not_finished: 'Only a case that is over can be read by a model.',
  closed: 'This application is closed, so no model reads its answers any more.',
  hold: 'No model reads anything while the advert is hidden or the company is suspended.',
  off: 'Suggestions are switched off for this case.',
  not_told:
    'Before the start the candidate was told that no AI model reads the answer. So none does.',
  nothing_handed_in: 'There is no answer to read.',
}

export function suggestionBlock(facts: {
  status: CaseStatus
  applicationActive: boolean
  onHold: boolean
  switchedOn: boolean
  told: boolean
  hasAnswer: boolean
}): SuggestionBlock | null {
  if (facts.status !== 'finished') return 'not_finished'
  if (!facts.switchedOn) return 'off'
  if (!facts.told) return 'not_told'
  if (!facts.hasAnswer) return 'nothing_handed_in'
  if (!facts.applicationActive) return 'closed'
  return facts.onHold ? 'hold' : null
}

/**
 * A file that the reader process could not turn into text. Then there are no
 * suggestions at all, also when something was written next to it: they would be
 * about half of the answer.
 */
export const UNREADABLE = {
  no_text: 'There is no text in the file, so it is probably a scan or a picture.',
  encrypted: 'The file needs a password.',
  broken: 'The file is damaged.',
  too_big: 'Reading the file takes too long.',
  too_long: 'The file is longer than what a model is given.',
  gone: 'The file is not there any more.',
} as const
export type Unreadable = keyof typeof UNREADABLE

/** "Case answer.pdf", safe to show and to put in a header. */
export function cleanFileName(name: string, otherwise: string): string {
  const clean = cleanPdfName(name)
  return clean === 'cv.pdf' && !/^cv\.pdf$/i.test(name.trim()) ? `${otherwise}.pdf` : clean
}

export function wordsIn(text: string): number {
  return text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’-]*/gu)?.length ?? 0
}

/**
 * Which text is the later one when somebody opens the page again: what this
 * browser kept or what the server has. Both times are the server's. A browser
 * saves a moment after the last key, so what is only a little older than the
 * server's still counts as the later one.
 */
export function laterText(
  kept: { text: string; at: number } | null,
  stored: { text: string; at: number | null }
): string {
  if (!kept) return stored.text
  return stored.at === null || kept.at > stored.at - 15_000 ? kept.text : stored.text
}
