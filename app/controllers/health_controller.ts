import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'

export default class HealthController {
  async show({ response }: HttpContext) {
    try {
      await db.rawQuery('select 1')
      return { ok: true }
    } catch {
      return response.serviceUnavailable({ ok: false })
    }
  }
}
