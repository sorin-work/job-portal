import type Application from '#models/application'
import type InterviewForm from '#models/interview_form'
import type InterviewFormCorrection from '#models/interview_form_correction'
import InterviewKit from '#models/interview_kit'
import type User from '#models/user'
import { toCsv } from '#domain/csv'
import {
  LEVELS,
  RECOMMENDATIONS,
  mayRead,
  sideBySide,
  wordsFor,
  type Level,
} from '#domain/interview_kit'
import { scorecardForEmployer } from '#presenters/scorecard_presenter'
import {
  blockFor,
  ownForm,
  readersOf,
  seatOfViewer,
  sentCount,
} from '#services/interview_form_service'

/**
 * Whoever has not sent their own form gets `sent`, a number, and nothing else
 * about the forms of others: no names, no words, no order.
 */
async function standing(application: Application, viewer: User) {
  const seat = await seatOfViewer(application.id, viewer.id)
  return {
    own: seat.own,
    reads: seat.reads,
    mayRead: mayRead(seat),
    sent: await sentCount(application.id),
    block: seat.own === 'none' ? await blockFor(application, seat) : null,
  }
}

/** The card on the page of an applicant. */
export function formsForApplicant(application: Application, viewer: User) {
  return standing(application, viewer)
}

/** A draft as its author's page takes it. */
export function draftOf(form: InterviewForm) {
  return { content: form.content, version: form.version, savedFrom: form.savedFrom }
}

const correction = (row: InterviewFormCorrection) => ({
  id: row.id,
  topic: row.topic,
  words: wordsFor(row.topic, row.value),
  reason: row.reason,
  at: row.createdAt.toISO()!,
})

/** The page with the viewer's own form. `whole`: they may know of the interview's scorecard. */
export async function formPage(application: Application, viewer: User, whole: boolean) {
  const form = await ownForm(application.id, viewer.id)
  const kit = await InterviewKit.findBy('jobId', application.jobId)
  const scorecard = whole ? await scorecardForEmployer(application) : null
  return {
    application: about(application),
    standing: await standing(application, viewer),
    // Said and not shown: a score that was read pulls one's own judgement towards it.
    scoresExist: !!scorecard?.card,
    kit: kit?.topics ?? null,
    form: form && {
      id: form.id,
      topics: form.topics,
      ...draftOf(form),
      begunAt: form.createdAt.toISO()!,
      sentAt: form.sentAt?.toISO() ?? null,
      kitChanged: !!kit && JSON.stringify(kit.topics) !== JSON.stringify(form.topics),
      corrections: form.corrections.map(correction),
    },
  }
}

const nameOf = (form: InterviewForm) => form.author?.fullName ?? 'Former member'

/**
 * The model's scorecard and what people wrote, topic by topic. `forms` are
 * from readForms, which has checked that the viewer may read them.
 */
export async function formsSideBySide(
  application: Application,
  forms: InterviewForm[],
  viewer: User
) {
  const scorecard = await scorecardForEmployer(application)
  const suggested = scorecard?.card ?? null
  const rows = sideBySide(
    suggested?.topics ?? [],
    forms.map((form) => form.topics)
  )
  const seat = await seatOfViewer(application.id, viewer.id)
  return {
    application: about(application),
    reads: seat.reads,
    readers: await readersOf(application.id),
    scorecard: suggested && { current: suggested.current, model: suggested.model },
    forms: forms.map((form) => ({
      id: form.id,
      name: nameOf(form),
      mine: form.authorId === viewer.id,
      sentAt: form.sentAt!.toISO()!,
      recommendation: RECOMMENDATIONS[form.content.recommendation!],
      reason: form.content.reason,
      corrections: form.corrections.filter((row) => row.topic === null).map(correction),
    })),
    topics: rows.map((row) => ({
      title: row.title,
      suggested: row.suggested === null ? null : suggested!.topics[row.suggested],
      answers: row.inForms.map((place, index) => {
        if (place === null) return null
        const form = forms[index]
        const { level, note } = form.content.answers[place]
        return {
          words: LEVELS[level!],
          note,
          // As the writer had it: the kit may have changed between two forms.
          lookFor: form.topics[place].lookFor,
          corrections: form.corrections.filter((item) => item.topic === place).map(correction),
        }
      }),
    })),
  }
}

/**
 * One line per form and topic, and one for the recommendation. In words only,
 * and without the model's scores: those mean nothing without their quotes.
 */
export function formsAsCsv(application: Application, forms: InterviewForm[]): string {
  const later = (form: InterviewForm, topic: number | null) =>
    form.corrections
      .filter((row) => row.topic === topic)
      .map((row) => {
        const day = row.createdAt.toUTC().toISODate()
        return `${day}: ${wordsFor(topic, row.value)} (${row.reason})`
      })
      .join('\n')
  return toCsv(
    [
      'Applicant',
      'Advert',
      'Written by',
      'Sent (UTC)',
      'Topic',
      'What a good answer shows',
      'Said',
      'Note',
      'Corrected later',
    ],
    forms.flatMap((form) => {
      const start = [
        application.candidateName,
        application.job.title,
        nameOf(form),
        form.sentAt!.toUTC().toFormat('yyyy-MM-dd HH:mm'),
      ]
      return [
        ...form.topics.map((topic, index) => {
          const { level, note } = form.content.answers[index]
          return [
            ...start,
            topic.title,
            topic.lookFor,
            LEVELS[level as Level],
            note,
            later(form, index),
          ]
        }),
        [
          ...start,
          'Recommendation',
          null,
          RECOMMENDATIONS[form.content.recommendation!],
          form.content.reason,
          later(form, null),
        ],
      ]
    })
  )
}

const about = (application: Application) => ({
  id: application.id,
  name: application.candidateName,
  job: { id: application.job.id, title: application.job.title },
})
