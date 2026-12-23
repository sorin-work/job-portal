import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type Application from '#models/application'
import CandidateProfile from '#models/candidate_profile'
import CaseAttempt from '#models/case_attempt'
import CaseDocument from '#models/case_document'
import CaseLevel from '#models/case_level'
import CaseSuggestion from '#models/case_suggestion'
import type User from '#models/user'
import WrittenCase from '#models/written_case'
import { caseAsText, casePrompts } from '#domain/case_prompt'
import type { InterviewTopic } from '#domain/interview'
import type { Person } from '#domain/redaction'
import { SCORING_TRIES, minutesUntilNextTry, type TopicScore } from '#domain/scorecard'
import {
  CASE_INSTRUCTIONS,
  SUGGESTION_BLOCKS,
  suggestionBlock,
  type SuggestionBlock,
  type Unreadable,
} from '#domain/written_case'
import { defineJob, dropLowPriority, underway } from '#services/background/queue'
import { documentsOf } from '#services/case_files'
import { CaseRefused, change, isOnHold, isOpen, isReadable } from '#services/case_service'
import { CvUnreadable, PDF_LIMITS, readPdfText } from '#services/cv_text'
import { scoreInterview, type Scored } from '#services/interview_scorer'
import { mediaSize, readMedia } from '#services/media_storage'
import {
  LlmBudgetReached,
  LlmError,
  LlmUnavailable,
  errorOfBlock,
  llmBlock,
  type LlmContext,
} from '#services/llm/index'
import { ownTarget } from '#services/llm/company_connection'
import { OWN_MODELS_AT_ONCE } from '#services/scorecard_service'

/**
 * What is said about an answer, point by point: levels that people give, and
 * suggestions of a model. The rules about quotes, scores and gaps are those of
 * the scorecards, and so is the code that asks the model (interview_scorer.ts).
 * There is no number for the whole answer, and nothing here moves an application.
 */

/** What is left waits for the next round of the scheduler. */
const ROUND_MAX = 20

/** A new row has no value yet instead of null. */
const sameTime = (a: DateTime | null | undefined, b: DateTime | null) =>
  !!a && !!b && a.toMillis() === b.toMillis()

/* ---------------------------------------------------------------- reading */

/** An attempt with the case as it is now and the suggestions there are. */
async function load(attemptId: number) {
  const attempt = await CaseAttempt.query()
    .where('id', attemptId)
    .preload('application', (q) =>
      q.preload('candidate').preload('job', (job) => job.preload('company'))
    )
    .preload('suggestion')
    .first()
  if (!attempt) return null
  const current = await WrittenCase.findBy('jobId', attempt.application.jobId)
  return { attempt, switchedOn: !!current?.suggestsScores }
}

export function hasAnswer({ answer, fileKey }: CaseAttempt) {
  return fileKey !== null || /[\p{L}\p{N}]/u.test(answer ?? '')
}

export function blockOf(attempt: CaseAttempt, switchedOn: boolean): SuggestionBlock | null {
  return suggestionBlock({
    status: attempt.status,
    applicationActive: isOpen(attempt.application),
    onHold: isOnHold(attempt.application.job),
    switchedOn,
    told: attempt.toldOfModel,
    hasAnswer: hasAnswer(attempt),
  })
}

/** Whether the suggestions are about the answer as it is. */
export function isCurrent(suggestion: CaseSuggestion | null, attempt: CaseAttempt) {
  return !!suggestion?.points && sameTime(suggestion.aboutFinishedAt, attempt.finishedAt)
}

/** How asking went since this end of the attempt. */
export function triesOf(suggestion: CaseSuggestion | null, attempt: CaseAttempt) {
  const mine = suggestion && sameTime(suggestion.triesFor, attempt.finishedAt) ? suggestion : null
  return {
    tries: mine?.tries ?? 0,
    problem: mine?.problem ?? null,
    unreadable: mine?.unreadable ?? null,
    nextTryAt: mine?.nextTryAt ?? null,
  }
}

const keyOf = (attemptId: number) => `case:${attemptId}`

/** A worker is at it or will come to it. */
export async function isAskedFor(attemptId: number) {
  return (await underway(keyOf(attemptId))) !== null
}

/** The company's model may be asked as well: the page before the start says so. */
const contextOf = (companyId: number): LlmContext => ({ companyId, ownModel: true })

export const suggestionModelBlock = (companyId: number) => llmBlock('scoring', contextOf(companyId))

/* ------------------------------------------------------------- suggesting */

/**
 * All that was handed in as one text. A file is only opened by the reader
 * process of the CVs. When it cannot be read there is no text at all, whatever
 * was written next to it.
 */
async function answerAsText({
  answer,
  fileKey,
}: CaseAttempt): Promise<{ text: string } | { unreadable: Unreadable }> {
  const parts = [answer?.trim() ?? '']
  if (fileKey) {
    if ((await mediaSize(fileKey)) === null) return { unreadable: 'gone' }
    try {
      const { text, cut } = await readPdfText(() => readMedia(fileKey))
      if (cut || text.length >= PDF_LIMITS.characters) return { unreadable: 'too_long' }
      parts.push(text)
    } catch (error) {
      if (!(error instanceof CvUnreadable)) throw error
      return { unreadable: error.reason }
    }
  }
  return { text: parts.filter(Boolean).join('\n\n') }
}

type Task = {
  title: string
  text: string
  points: InterviewTopic[]
  documents: Array<{ title: string; body: string | null }>
}

/** One question per point. The model gets the case, the point and the answer, and nothing else. */
function ask(
  task: Task,
  answer: string,
  person: Person,
  context: LlmContext,
  goOn?: () => Promise<boolean>
): Promise<Scored | null> {
  const question = caseAsText(task, task.documents)
  return scoreInterview(
    {
      topics: task.points,
      exchanges: task.points.map((_, topic) => ({ topic, followUp: false, question, answer })),
    },
    person,
    goOn,
    context,
    casePrompts
  )
}

/** For a trial of the team: one point, so that a page can show them one after the other. */
export async function suggestForTrial(
  current: WrittenCase,
  companyId: number,
  answer: string,
  point: number
): Promise<TopicScore | null> {
  if (!current.points[point]) return null
  const documents = await documentsOf(current.id)
  const { title, text, points } = current
  const scored = await ask(
    { title, text, points: [points[point]], documents },
    answer,
    { names: [], phones: [] },
    contextOf(companyId)
  )
  return scored?.topics[0] ?? null
}

async function personOf({ application }: CaseAttempt): Promise<Person> {
  const profile = await CandidateProfile.find(application.candidateId)
  const known = (values: Array<string | null | undefined>) => values.filter((value) => !!value)
  return {
    names: known([application.candidateName, application.candidate?.fullName]) as string[],
    phones: known([application.candidatePhone, profile?.phone]) as string[],
  }
}

type Payload = {
  attemptId: number
  companyId: number
  byScheduler: boolean
  /** The round of the suggestions a person wants new ones for. */
  replaces: number | null
}

async function suggest({ attemptId, companyId, byScheduler, replaces }: Payload) {
  const found = await load(attemptId)
  if (!found || blockOf(found.attempt, found.switchedOn)) return 'skipped'
  const { attempt } = found
  if (!isWanted(attempt, replaces)) return 'skipped'
  const finishedAt = attempt.finishedAt!

  /** Stores what came of it, unless the answer or the application changed meanwhile. */
  const store = (values: Partial<CaseSuggestion> | ((row: CaseSuggestion) => void)) =>
    change(attempt.applicationId, async (row, trx) => {
      if (!sameTime(row.finishedAt, finishedAt) || !isOpen(row.application)) return false
      const suggestion =
        (await CaseSuggestion.query({ client: trx }).where('attempt_id', row.id).first()) ??
        new CaseSuggestion().useTransaction(trx).merge({ attemptId, round: 0, tries: 0 })
      if (!sameTime(suggestion.triesFor, finishedAt)) {
        suggestion.merge({ triesFor: finishedAt, tries: 0, nextTryAt: null, problem: null })
        suggestion.unreadable = null
      }
      if (typeof values === 'function') values(suggestion)
      else suggestion.merge(values)
      await suggestion.save()
      return true
    })

  try {
    const read = await answerAsText(attempt)
    if ('unreadable' in read) {
      await store({ unreadable: read.unreadable, problem: null, nextTryAt: null })
      return 'unreadable'
    }
    const { title, text, points, documents } = attempt.task!
    const ids = documents.map(({ id }) => id)
    const rows = await CaseDocument.query().whereIn('id', ids)
    const bodies = new Map(rows.map((row) => [row.id, row.body]))
    const scored = await ask(
      {
        title,
        text,
        points,
        documents: documents.map((copy) => ({
          title: copy.title,
          body: bodies.get(copy.id) ?? null,
        })),
      },
      read.text,
      await personOf(attempt),
      contextOf(companyId),
      async () => {
        const now = await load(attemptId)
        return (
          !!now &&
          blockOf(now.attempt, now.switchedOn) === null &&
          sameTime(now.attempt.finishedAt, finishedAt)
        )
      }
    )
    if (!scored) return 'given_up'
    const stored = await store((row) =>
      row.merge({
        points: scored.topics,
        aboutFinishedAt: finishedAt,
        suggestedAt: DateTime.now(),
        connectionName: scored.connectionName,
        model: scored.model,
        instructions: CASE_INSTRUCTIONS,
        round: row.round + 1,
        tries: 0,
        nextTryAt: null,
        problem: null,
        unreadable: null,
      })
    )
    return stored ? 'suggested' : 'given_up'
  } catch (error) {
    if (!(error instanceof LlmError)) throw error
    await store((row) => {
      row.problem = error.message
      // A try that never reached a model does not count, nor one by a person.
      if (!byScheduler || error instanceof LlmUnavailable) return
      row.tries += 1
      const pause = minutesUntilNextTry(row.tries)
      row.nextTryAt = pause === null ? null : DateTime.now().plus({ minutes: pause })
    })
    // The model is fine, and other companies have a budget of their own.
    return error instanceof LlmBudgetReached ? 'paused' : 'failed'
  }
}

/** Too much for the reader can also mean that the machine was busy. */
export const mayReadAgain = (unreadable: Unreadable) => unreadable === 'too_big'

/** A second click, or one on a page from before, does not ask the model again. */
function isWanted(attempt: CaseAttempt, replaces: number | null) {
  const { suggestion } = attempt
  const { unreadable } = triesOf(suggestion, attempt)
  if (unreadable && !mayReadAgain(unreadable)) return false
  return !isCurrent(suggestion, attempt) || suggestion.round === replaces
}

/** One at a time per attempt, by its key. Whether there is another try is decided above. */
export const caseSuggestionJob = defineJob<Payload>('case_suggestions', {
  purpose: 'scoring',
  retryAfter: [1],
  async run(payload) {
    const result = await suggest(payload)
    // When the model does not answer for one, the others wait for the next
    // round instead of using up their tries.
    if (payload.byScheduler && result === 'failed') await dropLowPriority('case_suggestions')
    return result
  },
})

/** With a company's own model, in the lane that such models share. */
export const ownCaseSuggestionJob = defineJob<Payload>('case_suggestions_own', {
  lane: { name: 'llm:own', limit: OWN_MODELS_AT_ONCE },
  retryAfter: [1],
  async run(payload) {
    const result = await suggest(payload)
    if (payload.byScheduler && result === 'failed') {
      await dropLowPriority('case_suggestions_own', { companyId: payload.companyId })
    }
    return result
  },
})

async function jobFor(companyId: number) {
  const own = await ownTarget('scoring', contextOf(companyId))
  return own ? ownCaseSuggestionJob : caseSuggestionJob
}

/**
 * "Suggest now" and "suggest again". Only puts it into the queue, ahead of what
 * the scheduler put there; the page looks for the result. False when there is
 * nothing to do.
 */
export async function suggestNow(application: Application, replaces: number | null) {
  const { companyId } = application.job
  const modelBlock = await suggestionModelBlock(companyId)
  if (modelBlock) throw new CaseRefused(errorOfBlock(modelBlock).message)
  const row = await CaseAttempt.findBy('applicationId', application.id)
  const found = row && (await load(row.id))
  if (!found) throw new CaseRefused(SUGGESTION_BLOCKS.not_finished)
  const block = blockOf(found.attempt, found.switchedOn)
  if (block) throw new CaseRefused(SUGGESTION_BLOCKS[block])
  if (!isWanted(found.attempt, replaces)) return false
  const job = await jobFor(companyId)
  return job.add(
    { attemptId: found.attempt.id, companyId, byScheduler: false, replaces },
    { userId: application.candidateId, key: keyOf(found.attempt.id) }
  )
}

/** For the scheduler: queues answers that have no suggestions. Returns how many were added. */
export async function queueSuggestions(): Promise<number> {
  // Only a list to try: `suggest` decides, and stores under a lock.
  const due = await db
    .from('case_attempts as s')
    .join('applications as a', 'a.id', 's.application_id')
    .join('jobs as j', 'j.id', 'a.job_id')
    .join('companies as c', 'c.id', 'j.company_id')
    .join('written_cases as w', 'w.job_id', 'j.id')
    .leftJoin('case_suggestions as m', 'm.attempt_id', 's.id')
    .where({ 's.status': 'finished', 's.told_of_model': true, 'w.suggests_scores': true })
    .where((q) => q.whereNotNull('s.file_key').orWhereRaw(`s.answer ~ '[[:alnum:]]'`))
    .whereNotIn('a.status', ['hired', 'rejected', 'withdrawn'])
    .whereNotNull('a.candidate_id')
    .whereNull('j.hidden_at')
    .whereNull('c.suspended_at')
    .whereRaw('m.about_finished_at is distinct from s.finished_at')
    .where((q) =>
      q.whereRaw('m.tries_for is distinct from s.finished_at').orWhere((again) =>
        again
          .whereNull('m.unreadable')
          .where('m.tries', '<', SCORING_TRIES)
          .where((when) =>
            when.whereNull('m.next_try_at').orWhere('m.next_try_at', '<=', new Date())
          )
      )
    )
    // Those that failed before come after those nobody has tried.
    .orderByRaw('m.next_try_at asc nulls first')
    .orderBy('s.finished_at')
    .orderBy('s.id')
    .select('s.id', 'j.company_id', 'a.candidate_id')

  // A company that has used up its budget does not take the places of others.
  const jobs = new Map<number, Awaited<ReturnType<typeof jobFor>> | null>()
  let added = 0
  for (const { id, company_id: companyId, candidate_id: userId } of due) {
    if (added >= ROUND_MAX) break
    if (!jobs.has(companyId)) {
      const blocked = await suggestionModelBlock(companyId)
      jobs.set(companyId, blocked ? null : await jobFor(companyId))
    }
    const job = jobs.get(companyId)
    const isNew = await job?.add(
      { attemptId: id, companyId, byScheduler: true, replaces: null },
      { userId, key: keyOf(id), priority: 'low' }
    )
    if (isNew) added += 1
  }
  return added
}

/* ----------------------------------------------------------------- levels */

/** Undefined when there is no such point, or nothing to read yet. */
async function onPoint<Result>(
  applicationId: number,
  point: number,
  work: (attempt: CaseAttempt, suggested: number | null) => Promise<Result>
) {
  return change(applicationId, async (row, trx) => {
    if (!isReadable(row) || !row.task?.points[point]) return undefined
    const suggestion = await CaseSuggestion.query({ client: trx })
      .where('attempt_id', row.id)
      .first()
    const suggested = isCurrent(suggestion, row) ? suggestion!.points![point].score : null
    return work(row, suggested)
  })
}

/**
 * What a person says about one point, or null for "not enough to say". It is the
 * one that counts, and it stays when a model reads the answer again.
 */
export async function setLevel(
  application: Application,
  point: number,
  by: User,
  { level, reason }: { level: number | null; reason: string | null }
) {
  return onPoint(application.id, point, async (row, suggested) => {
    await CaseLevel.updateOrCreate(
      { attemptId: row.id, point },
      { level, reason, givenById: by.id, givenAt: DateTime.now() },
      { client: row.$trx }
    )
    return { suggested }
  })
}

export async function removeLevel(application: Application, point: number) {
  return onPoint(application.id, point, async (row, suggested) => {
    const [removed] = await CaseLevel.query({ client: row.$trx })
      .where('attempt_id', row.id)
      .where('point', point)
      .delete()
    return Number(removed) > 0 ? { suggested } : undefined
  })
}
