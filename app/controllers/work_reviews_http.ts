import type { HttpContext } from '@adonisjs/core/http'
import type Project from '#models/project'
import type { Judged } from '#domain/work_checks'
import { ReviewRefused, sendReview, type As } from '#services/work_review_service'
import { reviewValidator } from '#validators/work_checks'

/** Sending a review, the same for a colleague and for a contractor. */

/** The first message per field, for a form that keeps what was typed. */
export function problemsByField(messages: Array<{ field: string; message: string }>) {
  return Object.fromEntries(messages.toReversed().map(({ field, message }) => [field, message]))
}

export async function readReview({ request }: HttpContext, project: Project, as: As, id: number) {
  // By hand: the default puts all remarks into the session, which is a cookie.
  const [error, data] = await reviewValidator.tryValidate(request.all())
  if (error) {
    const messages = error.messages as Array<{ field: string; message: string }>
    const problems = messages.flatMap(({ field, message }) => {
      const index = /^answers\.(\d+)/.exec(field)?.[1]
      return index ? [[Number(index), message] as const] : []
    })
    throw new ReviewRefused('This review could not be read. Try again.', new Map(problems))
  }
  const { revision, answers } = data
  await sendReview(project, as, id, {
    revision,
    // Without an answer the service says which one is missing.
    answers: answers.map(({ answer, remark }) =>
      answer ? { answer, remark: remark ?? null } : undefined
    ) as Judged[],
  })
}

/** Back with what is wrong, next to the criterion it is about, or on with a thank you. */
export async function answerRefusals(
  { response, session }: HttpContext,
  done: string,
  again: string,
  work: () => Promise<void>
) {
  try {
    await work()
  } catch (error) {
    if (!(error instanceof ReviewRefused)) throw error
    if (error.problems.size) {
      session.flashErrors(
        Object.fromEntries(
          [...error.problems].map(([index, message]) => [`answers.${index}`, message])
        )
      )
    } else session.flash('error', error.message)
    return response.redirect().toPath(again)
  }
  session.flash('success', 'Your review is sent. The person reads it without your name.')
  return response.redirect().toPath(done)
}
