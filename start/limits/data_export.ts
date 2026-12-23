import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

/**
 * Both requests take the password, so this is what stops somebody with a
 * borrowed session from guessing it. That an archive is made once an hour is
 * kept with the archive: a mistyped password must not cost that hour.
 */
export const throttleDataExport = limiter.define('data_export', (ctx: HttpContext) =>
  limiter
    .allowRequests(10)
    .every('15 minutes')
    .usingKey(`data_export:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('Too many tries. Wait 15 minutes and try again.')
    })
)
