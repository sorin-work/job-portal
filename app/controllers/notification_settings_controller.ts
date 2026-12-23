import type { HttpContext } from '@adonisjs/core/http'
import User from '#models/user'
import { KIND_KEYS, NOTIFICATION_KINDS, isKind, kindsFor, wayOf } from '#domain/notification_kinds'
import { MAIL_RIGHTS } from '#domain/team_rights'
import type { TeamMail } from '#domain/house'
import { seatOf } from '#services/company_people'
import { choicesOf, saveChoices, stopKind, stopSummary } from '#services/notification_service'
import { notificationSettingsValidator } from '#validators/notifications'

const isTopic = (kind: string): kind is TeamMail => Object.hasOwn(MAIL_RIGHTS, kind)

/** What somebody wants to get by email, and the links that turn a kind off. */
export default class NotificationSettingsController {
  async show({ inertia, auth }: HttpContext) {
    const user = auth.user!
    const seat = await seatOf(user)
    const choices = await choicesOf(user.id)
    const usual = kindsFor({ applies: user.isCandidate, hires: !user.isCandidate }).filter(
      // Without news that their role never gets.
      (kind) => !seat || !isTopic(kind) || seat.membership.may(MAIL_RIGHTS[kind])
    )
    // And what a link in an email turned off, such as for an admin who also
    // works as a contractor: it has to be possible to turn it on again.
    const kinds = KIND_KEYS.filter((kind) => usual.includes(kind) || choices[kind])
    return inertia.render('notifications/settings', {
      choices: kinds.map((kind) => ({ kind, way: wayOf(choices, kind) })),
      email: user.email,
      company: seat && {
        name: seat.company.name,
        isHouse: seat.company.isHouse,
        managesIntegrations: seat.membership.may('integrations.manage'),
      },
    })
  }

  async update({ request, auth, response, session }: HttpContext) {
    const { choices, timeZone } = await request.validateUsing(notificationSettingsValidator)
    await saveChoices(auth.user!.id, choices, timeZone)
    session.flash('success', 'Saved.')
    return response.redirect().toPath('/notifications/settings')
  }

  /** Mail scanners open links, so opening one only asks. */
  async confirmStop(ctx: HttpContext) {
    const stop = await this.#stopOf(ctx)
    return ctx.inertia.render('notifications/stop', { what: stop?.what ?? null })
  }

  async stop(ctx: HttpContext) {
    const { response, session } = ctx
    const stop = await this.#stopOf(ctx)
    if (!stop) return response.redirect().back()
    await stop.save()
    session.flash('success', 'Done. From now on you find these at the bell on this site.')
    return response.redirect().toPath('/')
  }

  async #stopOf({ request, params }: HttpContext) {
    if (!request.hasValidSignature()) return null
    const user = await User.find(Number(params.user))
    if (!user) return null
    const kind = String(params.kind)
    if (kind === 'summary') {
      return { what: 'your daily summary', save: () => stopSummary(user.id) }
    }
    if (!isKind(kind)) return null
    const what = `emails about: ${NOTIFICATION_KINDS[kind].label}`
    return { what, save: () => stopKind(user.id, kind) }
  }
}
