import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

const perPerson = (name: string, most: number, every: string, message: string) =>
  limiter.define(name, (ctx: HttpContext) => {
    return limiter
      .allowRequests(most)
      .every(every)
      .usingKey(`${name}:${ctx.auth.user?.id ?? ctx.request.ip()}`)
      .limitExceeded((error) => {
        error.setMessage(message)
      })
  })

/** The page saves by itself every ten seconds while the text changes. */
export const throttleCaseSaves = perPerson(
  'case-saves',
  200,
  '10 minutes',
  'That was very quick. Wait a moment and try again.'
)

/** Ten megabytes each. */
export const throttleCaseFiles = perPerson(
  'case-files',
  40,
  '1 hour',
  'Those were a lot of files. Please wait a while and try again.'
)

/** Starts, breaks and changing one's mind; the last sends the team another email. */
export const throttleCaseSteps = perPerson(
  'case-steps',
  120,
  '1 hour',
  'That was a lot of clicks. Please wait a while and try again.'
)

/** A trial asks a model once per point. */
export const throttleCaseTrials = perPerson(
  'case-trials',
  80,
  '1 hour',
  'Those were a lot of trials. Please wait a while and try again.'
)
