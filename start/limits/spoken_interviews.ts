import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

const perAccount = (name: string, ctx: HttpContext) =>
  `${name}:${ctx.auth.user?.id ?? ctx.request.ip()}`

/**
 * An interview has 25 questions at most. This is room for two or three
 * recordings each in an hour, and typing goes on when it is used up.
 */
export const throttleRecording = limiter.define('recording', (ctx) => {
  return limiter
    .allowRequests(60)
    .every('1 hour')
    .usingKey(perAccount('recording', ctx))
    .limitExceeded((error) => {
      error.setMessage('That was a lot of recordings. Please type your answer.')
    })
})

/** Every one is a call to a model. More than recordings, because of retries. */
export const throttleWritingDown = limiter.define('writing_down', (ctx) => {
  return limiter
    .allowRequests(90)
    .every('1 hour')
    .usingKey(perAccount('writing_down', ctx))
    .limitExceeded((error) => {
      error.setMessage('That was a lot of recordings. Please type your answer.')
    })
})

export const throttleSpeech = limiter.define('speech', (ctx) => {
  return limiter
    .allowRequests(60)
    .every('1 hour')
    .usingKey(perAccount('speech', ctx))
    .limitExceeded((error) => {
      error.setMessage('That was read aloud a lot. Please read it yourself for a while.')
    })
})
