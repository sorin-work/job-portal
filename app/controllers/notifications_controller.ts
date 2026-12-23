import type { HttpContext } from '@adonisjs/core/http'
import { itemsOf, markRead, openItem } from '#services/notification_service'
import { readValidator } from '#validators/notifications'

/** What is new for whoever is signed in. */
export default class NotificationsController {
  async index({ inertia, auth, request }: HttpContext) {
    const before = Number(request.input('before'))
    const { lines, older } = await itemsOf(
      auth.user!,
      Number.isSafeInteger(before) && before > 0 ? before : undefined
    )
    return inertia.render('notifications/index', {
      items: lines.map(({ id, text, at, unread }) => ({ id, text, at: at.toISO()!, unread })),
      older,
    })
  }

  /** Opens what it is about, which is reading it. */
  async open({ params, auth, response, session }: HttpContext) {
    const path = await openItem(auth.user!, Number(params.id))
    if (path) return response.redirect().toPath(path)
    session.flash('error', 'There is nothing to see there any more.')
    return response.redirect().toPath('/notifications')
  }

  async read({ request, auth, response }: HttpContext) {
    const { upTo } = await request.validateUsing(readValidator)
    await markRead(auth.user!, upTo)
    return response.redirect().toPath('/notifications')
  }
}
