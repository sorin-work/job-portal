import { DEFAULT_GUIDE, INTERVIEW_TOPICS, type InterviewTopic } from '#domain/interview'

/**
 * Interviews held by people. A kit says what to ask about, everybody who
 * talks to an applicant fills in a form of their own, and nobody reads the
 * forms of the others before sending theirs. Everything is said in words:
 * there is no number to add up, on purpose.
 */

/** A talk of twenty minutes may be about a single topic, so there is no higher minimum. */
export const KIT_TOPICS = { min: 1, max: INTERVIEW_TOPICS.max }
export const KIT_QUESTIONS_MAX = 6
export const KIT_QUESTION_MAX = 300

/** A topic of the written interview, with the questions a person may ask. */
export type KitTopic = InterviewTopic & { questions: string[] }

/** The topics of a guide as the beginning of a kit. The model writes its questions itself. */
export function kitFromGuide(topics: InterviewTopic[]): KitTopic[] {
  return topics.map(({ title, lookFor }) => ({ title, lookFor, questions: [] }))
}

export const DEFAULT_KIT = kitFromGuide(DEFAULT_GUIDE.topics)

/** One question per line, as they are typed. */
export function readQuestions(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

/** Problems of a kit that a single field cannot show. */
export function kitProblem(topics: Array<{ title: string }>): string | null {
  const keys = topicKeys(topics.map(({ title }) => title))
  const twice = keys.findIndex((key) => key.place > 0)
  return twice === -1
    ? null
    : `There are two topics called “${topics[twice].title}”. Give them different names, so that everybody knows which one a form is about.`
}

/* --------------------------------------------------------------- a form */

export const LEVELS = {
  clear: 'Clearly shown',
  mostly: 'Mostly shown',
  partly: 'Only partly shown',
  missing: 'Not shown',
  not_asked: 'We did not talk about it',
} as const
export type Level = keyof typeof LEVELS
export const LEVEL_KEYS = Object.keys(LEVELS) as Level[]

export const RECOMMENDATIONS = {
  yes: 'Go on with this applicant',
  rather_yes: 'Rather go on',
  rather_no: 'Rather not go on',
  no: 'Do not go on',
  unsure: 'I cannot say',
} as const
export type Recommendation = keyof typeof RECOMMENDATIONS
export const RECOMMENDATION_KEYS = Object.keys(RECOMMENDATIONS) as Recommendation[]

export const FORM_TEXT_MAX = 4000
export const CORRECTION_REASON_MAX = 1000
/** Of one form. Whoever needs more should talk to the others. */
export const CORRECTIONS_MAX = 20

export type FormAnswer = { level: Level | null; note: string }
export type FormContent = {
  /** In the order of the topics that the form kept. */
  answers: FormAnswer[]
  recommendation: Recommendation | null
  /** Why, in a few words. */
  reason: string
}

export function emptyContent(topics: number): FormContent {
  return {
    answers: Array.from({ length: topics }, () => ({ level: null, note: '' })),
    recommendation: null,
    reason: '',
  }
}

/**
 * What keeps a form from being sent, or null. Sending opens the forms of the
 * others, so an empty one must not do.
 */
export function sendProblem(topics: Array<{ title: string }>, content: FormContent): string | null {
  const open = topics.filter((_, index) => !content.answers[index]?.level)
  if (open.length) {
    return `Choose a level for: ${open.map(({ title }) => title).join(', ')}. “${LEVELS.not_asked}” is one as well.`
  }
  if (content.answers.every(({ level }) => level === 'not_asked')) {
    return 'A form is about a conversation, so say something about at least one topic.'
  }
  if (!content.recommendation) return 'Choose what you recommend.'
  if (!/\p{L}/u.test(content.reason)) return 'Say in a few words why you recommend that.'
  return null
}

/** What is said now: as sent, or as corrected last. */
export function valueNow(sent: string, corrections: Array<{ value: string }>): string {
  return corrections.at(-1)?.value ?? sent
}

/** The words for a level or a recommendation, whichever `topic` says it is. */
export function wordsFor(topic: number | null, value: string): string {
  const words: Record<string, string> = topic === null ? RECOMMENDATIONS : LEVELS
  return words[value] ?? value
}

/* ------------------------------------------------------ who may read what */

/** How somebody of the team stands to the forms about one applicant. */
export type FormSeat = {
  own: 'none' | 'draft' | 'sent'
  /** They said that they take no part in the interviews, and so write no form. */
  reads: boolean
}

/**
 * The rule everything here is about. Reading is for those who have sent their
 * own form and for those who gave up writing one, so nobody ever writes a
 * form after having read another.
 */
export function mayRead(seat: FormSeat): boolean {
  return seat.own === 'sent' || seat.reads
}

export type FormBlock = 'erased' | 'reads' | 'closed' | 'no_kit'

export const FORM_BLOCKS: Record<FormBlock, string> = {
  erased: 'The candidate deleted their account, and everything written about them here went too.',
  reads: 'You chose to read the forms about this applicant without writing one.',
  closed: 'This application is closed, so nobody begins a form about it any more.',
  no_kit: 'This advert has no interview kit yet, so there are no topics to write about.',
}

/** Why somebody without a form cannot begin one, or null. */
export function beginBlock(facts: {
  erased: boolean
  reads: boolean
  active: boolean
  hasKit: boolean
}): FormBlock | null {
  if (facts.erased) return 'erased'
  if (facts.reads) return 'reads'
  if (!facts.active) return 'closed'
  return facts.hasKit ? null : 'no_kit'
}

/* ------------------------------------------------------ saving a draft */

/**
 * Every page that writes has a random `tab`, and gives every save a higher
 * `version`. `base` is the last version it knows to be on the server.
 */
export type DraftStamp = { version: number; savedFrom: string | null }

/**
 * Whether a save may replace what is stored. A page may go on from its own
 * save whose answer it never got, but not from what another page has written,
 * and an old request that arrives late changes nothing.
 */
export function mayReplace(
  stored: DraftStamp,
  save: { base: number; version: number; tab: string }
): boolean {
  const known = save.base === stored.version || save.tab === stored.savedFrom
  return known && save.version > stored.version
}

/**
 * Which text a page begins with when this browser still has one that was not
 * confirmed. `ask`: both were changed, so the writer has to choose.
 */
export function draftToShow(
  stored: DraftStamp,
  kept: { base: number; tab: string } | null
): 'stored' | 'kept' | 'ask' {
  if (!kept) return 'stored'
  return kept.base === stored.version || kept.tab === stored.savedFrom ? 'kept' : 'ask'
}

/* ------------------------------------------------------------ side by side */

/**
 * A topic by its name, however it is spaced, written large or ended. The
 * place tells two of the same name apart.
 */
function topicKeys(titles: string[]): Array<{ name: string; place: number }> {
  const seen = new Map<string, number>()
  return titles.map((title) => {
    const name = title
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[\s.,:;!?]+$/, '')
    const place = seen.get(name) ?? 0
    seen.set(name, place + 1)
    return { name, place }
  })
}

export type TopicRow = {
  title: string
  /** Where it is on the model's scorecard, or null. */
  suggested: number | null
  /** Where it is in each form, in the order of the forms. */
  inForms: Array<number | null>
}

/**
 * The topics of all forms and of the model's scorecard, each of them once.
 * Those of the forms come first. Two topics are the same when they have the
 * same name; nothing guesses beyond that.
 */
export function sideBySide(
  suggested: Array<{ title: string }>,
  forms: Array<Array<{ title: string }>>
): TopicRow[] {
  const rows = new Map<string, TopicRow>()
  const add = (topics: Array<{ title: string }>, put: (row: TopicRow, index: number) => void) => {
    const keys = topicKeys(topics.map(({ title }) => title))
    keys.forEach(({ name, place }, index) => {
      const key = `${place} ${name}`
      const row = rows.get(key) ?? {
        title: topics[index].title,
        suggested: null,
        inForms: forms.map(() => null),
      }
      rows.set(key, row)
      put(row, index)
    })
  }
  forms.forEach((topics, form) =>
    add(topics, (row, index) => {
      row.inForms[form] = index
    })
  )
  add(suggested, (row, index) => {
    row.suggested = index
  })
  return [...rows.values()]
}
