import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

const perAccount = (name: string, ctx: HttpContext) =>
  `${name}:${ctx.auth.user?.id ?? ctx.request.ip()}`

/** Three questions, each recorded a few times, for several applications. */
export const throttleVideoUpload = limiter.define('video_upload', (ctx) => {
  return limiter
    .allowRequests(40)
    .every('1 hour')
    .usingKey(perAccount('video_upload', ctx))
    .limitExceeded((error) => {
      error.setMessage('That was a lot of recordings. Wait an hour, or answer in writing.')
    })
})

/**
 * Parts are 1 MB, so this is about 3 GB an hour: forty recordings of the
 * longest length with some parts sent twice.
 */
export const throttleVideoParts = limiter.define('video_parts', (ctx) => {
  return limiter
    .allowRequests(3000)
    .every('1 hour')
    .usingKey(perAccount('video_parts', ctx))
    .limitExceeded((error) => {
      error.setMessage('That was a lot of recordings. Wait an hour, or answer in writing.')
    })
})
