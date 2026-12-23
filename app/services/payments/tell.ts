import { DateTime } from 'luxon'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Invoice from '#models/invoice'
import InvoiceUpdateNotification, { type InvoiceNews } from '#mails/invoice_update_notification'
import MoneyProblemNotification, { type MoneyProblem } from '#mails/money_problem_notification'

/** Tells whoever has to know, if there is anybody. */
export async function tellAbout(
  invoice: Invoice,
  news: InvoiceNews,
  trx: TransactionClientContract
) {
  const message = await InvoiceUpdateNotification.about(invoice.id, news, trx)
  if (message) await mail.sendLater(message, { client: trx })
}

/**
 * Something about the money of an invoice needs a person: no payout leaves
 * for it until an admin has looked, and every admin gets an email. `invoice`
 * has to be locked.
 */
export async function hold(invoice: Invoice, why: MoneyProblem, trx: TransactionClientContract) {
  if (!invoice.heldAt) {
    invoice.heldAt = DateTime.now()
    await invoice.useTransaction(trx).save()
  }
  await tellAdmins(invoice, why, trx)
}

export async function tellAdmins(
  invoice: Invoice,
  why: MoneyProblem,
  trx: TransactionClientContract
) {
  const message = await MoneyProblemNotification.about(invoice.id, why, trx)
  if (message) await mail.sendLater(message, { client: trx })
}
