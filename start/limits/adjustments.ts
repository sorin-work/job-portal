import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

const actions = (name: string, most: number) =>
  limiter.define(name, (ctx: HttpContext) => {
    return limiter
      .allowRequests(most)
      .every('1 hour')
      .usingKey(`${name}:${ctx.auth.user?.id ?? ctx.request.ip()}`)
      .limitExceeded((error) => {
        error.setMessage('That was a lot of clicks. Please wait a while and try again.')
      })
  })

/** Breaks and the choice on the profile. High enough for many short breaks. */
export const throttleAdjustments = actions('adjustments', 200)

/** Changing one's mind: asking again after this sends the team another email. */
export const throttleTakingBack = actions('person_take_back', 5)

/** The answers of a team. */
export const throttlePersonAnswers = actions('person_answers', 120)
