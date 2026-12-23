import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import env from '#start/env'
import {
  addVisit,
  dropVisit,
  readVisits,
  secondsToKeep,
  visitTo,
  type Visit,
} from '#domain/referrals'

/**
 * Which referral links this browser has opened: a signed cookie, so that the
 * server stores nothing about people who only looked. It outlives signing up
 * and signing in, which is what it is for.
 */
export const REFERRAL_COOKIE = 'job-portal-referral'

export function rememberedCode(ctx: HttpContext, jobId: number): string | null {
  return visitTo(visits(ctx), jobId)?.code ?? null
}

export function rememberReferral(ctx: HttpContext, jobId: number, code: string) {
  write(ctx, addVisit(visits(ctx), jobId, code, new Date()))
}

export function forgetReferral(ctx: HttpContext, jobId: number) {
  const before = visits(ctx)
  const after = dropVisit(before, jobId)
  if (after.length < before.length) write(ctx, after)
}

function visits({ request }: HttpContext) {
  return readVisits(request.cookie(REFERRAL_COOKIE), new Date())
}

function write({ response }: HttpContext, kept: Visit[]) {
  if (!kept.length) {
    response.clearCookie(REFERRAL_COOKIE)
    return
  }
  response.cookie(REFERRAL_COOKIE, kept, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    // As for the session: off only for plain http, such as the local docker setup.
    secure: env.get('COOKIE_SECURE', app.inProduction),
    maxAge: secondsToKeep(kept, new Date()),
  })
}
