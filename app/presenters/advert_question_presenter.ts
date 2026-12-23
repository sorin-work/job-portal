import type Job from '#models/job'
import type User from '#models/user'
import { questionState, type QuestionState } from '#domain/advert_questions'
import { machineAnswers, publishedOn } from '#services/advert_answer_service'
import { questionsAbout, questionsOf, takesQuestions } from '#services/advert_question_service'
import { llmAvailable } from '#services/llm/index'
import { ownTarget } from '#services/llm/company_connection'

/**
 * For the page of an advert, for whoever reads it. Needs the company loaded.
 * What somebody asked the team is there for them alone.
 */
export async function questionsOnAdvert(job: Job, viewer: User | undefined) {
  const published = await publishedOn(job.id)
  const mine = viewer?.isCandidate ? await questionsOf(job.id, viewer) : []
  return {
    published: published.map(({ id, question, answer }) => ({ id, question, answer })),
    /** Null while nothing can be asked: a closed or hidden advert, or a draft. */
    box: takesQuestions(job)
      ? {
          /** Whose AI model answers first, or null when only the team does. */
          machine: await whoseMachine(job),
          team: mayAskTeam(viewer),
        }
      : null,
    mine: mine.map((one) => ({
      id: one.id,
      question: one.question,
      state: questionState(one, job.isOpen),
      answer: one.answer,
    })),
  }
}

async function whoseMachine(job: Job): Promise<'site' | 'company' | null> {
  if (!(await machineAnswers(job))) return null
  return (await ownTarget('advert_question', { companyId: job.companyId })) ? 'company' : 'site'
}

/**
 * Only candidates with a confirmed address: they get the answer by email, and
 * every question is an email to a team.
 */
function mayAskTeam(viewer: User | undefined): 'yes' | 'sign_in' | 'verify' | 'no' {
  if (!viewer) return 'sign_in'
  if (!viewer.isCandidate) return 'no'
  return viewer.isVerified ? 'yes' : 'verify'
}

export type QuestionsOnAdvert = Awaited<ReturnType<typeof questionsOnAdvert>>

/**
 * For the team. Picked by hand: that there is somebody behind a question is all
 * they get to know, and a day instead of a time.
 */
export async function questionsForTeam(job: Job) {
  const all = await questionsAbout(job.id)
  const published = await publishedOn(job.id)
  const inState = (state: QuestionState) =>
    all.filter((question) => questionState(question, job.isOpen) === state)
  return {
    job: {
      id: job.id,
      title: job.title,
      path: job.path,
      status: job.status,
      open: job.isOpen,
      hidden: job.hiddenAt !== null || job.company.isSuspended,
    },
    machine: {
      on: job.aiAnswers,
      available: await llmAvailable('advert_question', { companyId: job.companyId }),
    },
    open: inState('open').map((one) => ({
      id: one.id,
      question: one.question,
      on: one.askedAt.toUTC().toISODate()!,
    })),
    answered: inState('answered')
      .reverse()
      .map((one) => ({
        id: one.id,
        question: one.question,
        answer: one.answer!,
        on: one.answeredAt!.toUTC().toISODate()!,
        by: one.answeredBy?.fullName ?? 'Former member',
        published: one.publishedAnswerId !== null,
      })),
    setAside: inState('set_aside').length,
    ended: inState('ended').length,
    published: published.map(({ id, question, answer }) => ({ id, question, answer })),
  }
}

export type QuestionsForTeam = Awaited<ReturnType<typeof questionsForTeam>>
