import env from '#start/env'
import router from '@adonisjs/core/services/router'
import type User from '#models/user'

export function appUrl() {
  return (env.get('APP_URL') ?? `http://${env.get('HOST')}:${env.get('PORT')}`).replace(/\/+$/, '')
}

export function absoluteUrl(path: string) {
  return appUrl() + (path.startsWith('/') ? path : `/${path}`)
}

/**
 * The address is part of the signed query string, so a link sent before an
 * email change stops working once the address is different.
 */
export function emailVerificationUrl(user: User) {
  return router
    .builder()
    .prefixUrl(appUrl())
    .params({ id: user.id })
    .qs({ email: user.email })
    .makeSigned('verify_email', { expiresIn: '24h' })
}
