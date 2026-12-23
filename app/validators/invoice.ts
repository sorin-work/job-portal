import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import { COUNTRY_CODES } from '#domain/countries'
import { BILLING_DETAILS_MAX, CREDIT_REASON_MAX } from '#domain/invoices'

export const issueInvoiceValidator = vine.compile(
  vine.object({
    engagementId: vine.number().withoutDecimals().positive(),
    /** The weeks as they were on the page. */
    weeks: vine.array(vine.number().withoutDecimals().positive()).minLength(1).maxLength(1000),
  })
)

export const billingDetailsValidator = vine.compile(
  vine.object({ details: vine.string().trim().maxLength(BILLING_DETAILS_MAX).nullable() })
)

export const creditInvoiceValidator = vine.compile(
  vine.object({ reason: vine.string().trim().minLength(3).maxLength(CREDIT_REASON_MAX) })
)
creditInvoiceValidator.messagesProvider = new SimpleMessagesProvider({
  'reason.required': 'Write what was wrong. It is printed on the credit note.',
})

export const payoutAccountValidator = vine.compile(
  vine.object({ country: vine.enum(COUNTRY_CODES) })
)
payoutAccountValidator.messagesProvider = new SimpleMessagesProvider({
  required: 'Choose the country you live in.',
  enum: 'Choose the country you live in.',
})
