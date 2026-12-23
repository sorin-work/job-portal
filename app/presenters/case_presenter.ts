import { DateTime } from 'luxon'
import type Application from '#models/application'
import type CaseAttempt from '#models/case_attempt'
import CaseDocument from '#models/case_document'
import CaseLevel from '#models/case_level'
import CaseSuggestion from '#models/case_suggestion'
import WrittenCase from '#models/written_case'
import { breakSeconds, breakSecondsLeft, isOnBreak } from '#domain/adjustments'
import { renderMarkdown } from '#domain/markdown'
import { scorecardStatus } from '#domain/scorecard'
import { SUGGESTION_BLOCKS, UNREADABLE, type DocumentCopy } from '#domain/written_case'
import { dayOf } from '#presenters/interview_presenter'
import { breaksOf, standingChoice } from '#services/adjustments'
import { caseFileUrl, documentsOf } from '#services/case_files'
import {
  blockOf as suggestionBlockOf,
  hasAnswer,
  isAskedFor,
  isCurrent,
  mayReadAgain,
  suggestionModelBlock,
  triesOf,
} from '#services/case_reading'
import {
  blockOf,
  canTakeBack,
  findForApplication,
  hasNewClock,
  isOpen,
  isReadable,
  isWorking,
  maySendAgain,
  secondsLeftOf,
  wayStateOf,
} from '#services/case_service'
import { errorOfBlock } from '#services/llm/index'

/* -------------------------------------------------------------- documents */

function presentDocument(row: CaseDocument, seconds?: number) {
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    /** Shown as it is, never as HTML. */
    body: row.body,
    file: row.fileKey
      ? {
          name: row.fileName!,
          size: row.fileSize ?? 0,
          url: caseFileUrl('document', row.id, seconds),
        }
      : null,
  }
}

/** The documents an attempt began with, also those the team has replaced since. */
async function documentsIn(copies: DocumentCopy[], seconds?: number) {
  const ids = copies.map(({ id }) => id)
  const rows = await CaseDocument.query().whereIn('id', ids).orderBy('id')
  return rows.map((row) => presentDocument(row, seconds))
}

/** For the page where the team sets it up, and for a trial. */
export async function caseForTeam(current: WrittenCase) {
  const { title, text, minutes, points, enabled, suggestsScores } = current
  const rows = await documentsOf(current.id)
  return {
    title,
    text,
    minutes,
    points,
    enabled,
    suggestsScores,
    documents: rows.map((row) => presentDocument(row)),
  }
}

/* -------------------------------------------------------------- candidate */

const fileOf = (attempt: CaseAttempt, seconds?: number) =>
  attempt.fileKey && {
    name: attempt.fileName!,
    size: attempt.fileSize ?? 0,
    url: caseFileUrl('answer', attempt.id, seconds),
  }

/**
 * What the candidate's page gets, field by field. The task and its documents
 * come with the start, and not while the clock stands still. That there is a
 * list of what a good answer shows is said on the page; what is on it is not
 * sent, and neither is anything that a model or a person said about the answer.
 */
export async function caseForCandidate(attempt: CaseAttempt) {
  const { application } = attempt
  const current = attempt.task ? null : await WrittenCase.findBy('jobId', application.jobId)
  const task = attempt.task
  const open = attempt.status === 'invited' || attempt.status === 'active'
  const block = open ? await blockOf(attempt) : null
  const now = new Date()
  const breaks = breaksOf(attempt)
  const onBreak = attempt.status === 'active' && isOnBreak(breaks, now)
  const working = isWorking(attempt) && !block
  const minutes = task?.minutes ?? current?.minutes ?? 0
  const secondsLeft = Math.max(0, Math.round(secondsLeftOf(attempt)))
  // The links have to work until the end, with the breaks and a little more.
  const linksFor = secondsLeft + breakSeconds(minutes) + 10 * 60
  const documents = task?.documents ?? (current ? await documentsOf(current.id) : [])
  const way = attempt.status === 'declined' ? await wayStateOf(attempt) : null

  return {
    id: attempt.id,
    applicationId: application.id,
    status: attempt.status,
    endReason: attempt.endReason,
    block,
    expired: attempt.status === 'invited' && attempt.expiresAt.toJSDate() <= now,
    expiresAt: attempt.expiresAt.toISO()!,
    job: { title: application.job.title, company: application.job.company.name },
    title: task?.title ?? current?.title ?? '',
    /** The usual limit. What they have themselves is in secondsLeft. */
    minutes,
    documentCount: documents.length,
    /** Before the start: whether a model may read it. Afterwards: what they were told. */
    modelReads: attempt.startedAt
      ? attempt.toldOfModel
      : !!current?.suggestsScores &&
        (await suggestionModelBlock(application.job.companyId)) !== 'unavailable',
    /** Set where there is a start, and with it a choice. */
    timeChoice:
      attempt.status === 'invited' || hasNewClock(attempt)
        ? await standingChoice(application.candidateId!)
        : null,
    onBreak,
    breakSecondsLeft: onBreak
      ? (attempt.breakUntil!.toMillis() - now.getTime()) / 1000
      : breakSecondsLeft(minutes, breaks),
    paused: hasNewClock(attempt),
    secondsLeft,
    task:
      working && task
        ? {
            html: renderMarkdown(task.text),
            documents: await documentsIn(task.documents, linksFor),
          }
        : null,
    // Their own work, except while the clock is stopped.
    written:
      working || !open
        ? {
            text: attempt.answer ?? '',
            savedAt: attempt.answerSavedAt?.toMillis() ?? null,
            file: fileOf(attempt, linksFor) || null,
          }
        : null,
    /** The browser keeps unsent text with the server's time, to know which is later. */
    now: now.getTime(),
    way: way && { ...way, canTakeBack: canTakeBack(attempt) && way.answer !== 'contacted' },
  }
}

/** A line about the case for the candidate's application page. */
export async function caseLinkForCandidate(application: Application) {
  const attempt = await findForApplication(application.id)
  if (!attempt) return null
  const way = attempt.status === 'declined' ? await wayStateOf(attempt) : null
  return {
    id: attempt.id,
    status: attempt.status,
    expired: attempt.status === 'invited' && maySendAgain(attempt),
    expiresAt: attempt.expiresAt.toISO()!,
    answered: way !== null && way.answer !== null,
  }
}

/* ------------------------------------------------------------------- team */

/** The state of the case next to an application, and whether it can be sent. */
export async function caseForEmployer(application: Application) {
  const attempt = await findForApplication(application.id)
  const current = await WrittenCase.findBy('jobId', application.jobId)
  const active = isOpen(application)
  const offer = {
    enabled: !!current?.enabled,
    canInvite: active && !!current?.enabled && (!attempt || maySendAgain(attempt)),
  }
  if (!attempt) return { offer, attempt: null }
  const way = attempt.status === 'declined' ? await wayStateOf(attempt) : null
  return {
    offer,
    attempt: {
      status: attempt.status,
      endReason: attempt.endReason,
      expired: attempt.status === 'invited' && maySendAgain(attempt),
      invitedOn: dayOf(attempt.createdAt)!,
      // Days, and no time that was used: from the start and the end anybody
      // could tell who had more time. It is the same for everybody.
      expiresOn: attempt.status === 'invited' ? dayOf(attempt.expiresAt) : null,
      startedOn: dayOf(attempt.startedAt),
      finishedOn: dayOf(attempt.finishedAt),
      declinedOn: dayOf(attempt.declinedAt),
      readable: isReadable(attempt),
      /** Somebody has to act on it while it is open. */
      way: way && { answer: way.answer, open: active },
    },
  }
}

/**
 * Everything about one answer for the team, once it is over: the case as it was,
 * what was handed in, and what people and a model say about each point.
 */
export async function caseReport(application: Application) {
  const summary = await caseForEmployer(application)
  const attempt = await findForApplication(application.id)
  if (!attempt?.task || !isReadable(attempt)) return { ...summary, report: null }

  const { task } = attempt
  const suggestion = await CaseSuggestion.findBy('attemptId', attempt.id)
  const levels = await CaseLevel.query().where('attempt_id', attempt.id).preload('givenBy')
  const suggestions = await presentSuggestions(application, attempt, suggestion)
  const over = attempt.finishedAt ?? attempt.declinedAt
  return {
    ...summary,
    report: {
      title: task.title,
      html: renderMarkdown(task.text),
      documents: await documentsIn(task.documents),
      answer: attempt.answer?.trim() ? attempt.answer : null,
      file: fileOf(attempt) || null,
      hasAnswer: hasAnswer(attempt),
      suggestions,
      points: task.points.map(({ title, lookFor }, index) => {
        const given = levels.find((row) => row.point === index)
        return {
          title,
          lookFor,
          suggestion: suggestions?.shown ? suggestion!.points![index] : null,
          level: given
            ? {
                level: given.level,
                reason: given.reason,
                by: given.givenBy?.fullName ?? 'Former member',
                on: dayOf(given.givenAt)!,
                /** The candidate went on after it. */
                beforeEnd: over !== null && given.givenAt < over,
              }
            : null,
        }
      }),
    },
  }
}

/** How it stands with the suggestions, or null when there is no word to say about them. */
async function presentSuggestions(
  application: Application,
  attempt: CaseAttempt,
  suggestion: CaseSuggestion | null
) {
  const current = await WrittenCase.findBy('jobId', application.jobId)
  const block = suggestionBlockOf(attempt, !!current?.suggestsScores)
  const modelBlock = await suggestionModelBlock(attempt.application.job.companyId)
  const { tries, problem, unreadable, nextTryAt } = triesOf(suggestion, attempt)
  const about = isCurrent(suggestion, attempt)
  const status =
    unreadable && !about
      ? ('unreadable' as const)
      : scorecardStatus({
          interview: attempt.status === 'finished' ? 'finished' : 'person',
          block: block === 'not_told' ? 'terms' : block && 'closed',
          modelAvailable: modelBlock !== 'unavailable',
          card: about ? 'current' : suggestion?.points ? 'old' : 'none',
          running: await isAskedFor(attempt.id),
          tries,
        })
  if (!status) return null
  const shown = !!suggestion?.points && status !== 'unscored'
  return {
    status,
    shown,
    canSuggest:
      modelBlock !== 'unavailable' &&
      block === null &&
      status !== 'running' &&
      (status !== 'unreadable' || mayReadAgain(unreadable!)),
    // Said instead of when the next try is: there is none before that.
    paused:
      modelBlock === 'budget' && (status === 'waiting' || status === 'retrying')
        ? `${errorOfBlock(modelBlock).message} The suggestions are made by themselves after that.`
        : null,
    note: status === 'unscored' ? SUGGESTION_BLOCKS.not_told : null,
    unreadable: status === 'unreadable' ? UNREADABLE[unreadable!] : null,
    problem,
    retriesLater: nextTryAt !== null && nextTryAt > DateTime.now(),
    model: shown ? suggestion!.model : null,
    suggestedOn: shown ? dayOf(suggestion!.suggestedAt) : null,
    round: about ? suggestion!.round : null,
    current: about,
  }
}
