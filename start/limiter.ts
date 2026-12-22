/*
|--------------------------------------------------------------------------
| Rate limits
|--------------------------------------------------------------------------
|
| Limits for the requests that are worth guessing, flooding or scripting.
| Keys combine the IP address with the account or the advert, so one noisy
| office network does not lock out everyone behind it.
|
*/

import limiter from '@adonisjs/limiter/services/main'

/**
 * Ten tries per address and IP in 15 minutes, then a 15 minute block.
 * Counting per address as well slows a guess spread over many IPs.
 */
export const throttleLogin = limiter.define('login', (ctx) => {
  const email = String(ctx.request.input('email', '')).trim().toLowerCase().slice(0, 254)
  return limiter
    .allowRequests(10)
    .every('15 minutes')
    .blockFor('15 minutes')
    .usingKey(`login:${ctx.request.ip()}:${email}`)
    .limitExceeded((error) => {
      error.setMessage('Too many sign-in attempts. Wait 15 minutes and try again.')
    })
})

/**
 * Password reset and verification emails: five an hour from one IP.
 */
export const throttleEmails = limiter.define('emails', (ctx) => {
  return limiter
    .allowRequests(5)
    .every('1 hour')
    .usingKey(`emails:${ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('Too many emails asked for. Try again in an hour.')
    })
})

/**
 * Twenty applications a day per account is far more than a person sends.
 */
export const throttleApply = limiter.define('apply', (ctx) => {
  return limiter
    .allowRequests(20)
    .every('1 day')
    .usingKey(`apply:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('You have sent a lot of applications today. Try again tomorrow.')
    })
})

/**
 * Ten reports an hour per account.
 */
export const throttleReport = limiter.define('report', (ctx) => {
  return limiter
    .allowRequests(10)
    .every('1 hour')
    .usingKey(`report:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('Too many reports in a short time. Try again later.')
    })
})

/**
 * Drafts and checks by a language model, which cost money: twenty an hour
 * for the whole company.
 */
export const throttleDrafting = limiter.define('drafting', (ctx) => {
  return limiter
    .allowRequests(20)
    .every('1 hour')
    .usingKey(`drafting:${ctx.company.id}`)
    .limitExceeded((error) => {
      error.setMessage(
        'Your company has asked for a lot of drafts and checks. Try again in an hour.'
      )
    })
})
