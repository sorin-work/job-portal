import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'
import { errors } from '@adonisjs/limiter'
import { visitorKey } from '#domain/visitor_key'

/**
 * Anybody can ask a model about an advert, without an account, and the company
 * pays. So there is a limit for one visitor, one for an advert and one for a
 * company, and each of them holds when the ones before are got around. What it
 * can cost is worked out in docs/advert-questions.md.
 */
export const ANSWERS_A_DAY = { visitor: 20, advert: 60, company: 100 }

const perVisitor = (name: string, most: number, time: string, wait: string) =>
  limiter.define(name, ({ request }: HttpContext) =>
    limiter
      .allowRequests(most)
      .every(time)
      .usingKey(`${name}:${visitorKey(request.ip())}`)
      .limitExceeded((error) => {
        error.setMessage(`Those were a lot of questions from your network. Try again ${wait}.`)
      })
  )

/** Two, so that a quick look at ten adverts works and a script does not get far. */
export const throttleVisitorHour = perVisitor('ask_hour', 10, '1 hour', 'in an hour')
export const throttleVisitorDay = perVisitor(
  'ask_day',
  ANSWERS_A_DAY.visitor,
  '1 day',
  'tomorrow, or read the advert'
)

/** Counts one call to a model. False when the advert or the company has had its share today. */
export async function takeAnswerOfToday(job: { id: number; companyId: number }) {
  const limits: Array<[number, string]> = [
    [ANSWERS_A_DAY.advert, `answers_advert:${job.id}`],
    [ANSWERS_A_DAY.company, `answers_company:${job.companyId}`],
  ]
  for (const [requests, key] of limits) {
    try {
      await limiter.use({ requests, duration: '1 day' }).consume(key)
    } catch (error) {
      if (!(error instanceof errors.E_TOO_MANY_REQUESTS)) throw error
      return false
    }
  }
  return true
}

/** Each one is an email to a whole team. */
export const throttleTeamQuestions = limiter.define('advert_questions', (ctx: HttpContext) =>
  limiter
    .allowRequests(10)
    .every('1 day')
    .usingKey(`advert_questions:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('You have sent ten questions today. Try again tomorrow.')
    })
)
