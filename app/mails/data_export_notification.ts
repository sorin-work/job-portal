import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import DataExport from '#models/data_export'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/**
 * The data somebody asked for can be downloaded, or could not be put together.
 * It has no link to the file: the page asks for the password.
 */
export default class DataExportNotification extends QueuedMail {
  readonly queueName = 'data_export'
  subject: string

  constructor(
    private to: string,
    private details: {
      id: number
      userId: number
      name: string
      ready: boolean
      /** Until when it is there. Null when it failed. */
      until: string | null
    }
  ) {
    super()
    this.subject = details.ready ? 'Your data is ready' : 'Your data could not be put together'
  }

  get userId() {
    return this.details.userId
  }

  toQueue() {
    return { exportId: this.details.id }
  }

  static async about(id: number, trx?: TransactionClientContract) {
    const row = await DataExport.query(trx && { client: trx })
      .where('id', id)
      .preload('user')
      .first()
    if (!row || row.status === 'waiting') return null
    if (row.expiresAt && row.expiresAt.toMillis() <= Date.now()) return null
    return new DataExportNotification(row.user.email, {
      id,
      userId: row.userId,
      name: row.user.fullName,
      ready: row.status === 'ready',
      until: row.expiresAt && `${row.expiresAt.toUTC().toFormat('d LLLL yyyy, HH:mm')} UTC`,
    })
  }

  static fromQueue({ exportId }: { exportId: number }) {
    return DataExportNotification.about(exportId)
  }

  prepare() {
    const { name, ready, until } = this.details
    const data = { name, ready, until, url: absoluteUrl('/account/export') }
    this.message
      .to(this.to)
      .htmlView('emails/data_export', data)
      .textView('emails/data_export_text', data)
  }
}
