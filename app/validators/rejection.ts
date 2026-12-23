import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import type { FieldContext } from '@vinejs/vine/types'
import { REJECTION_LIMITS, REJECTION_REASONS, leftOverLabel } from '#domain/rejection'
import { keysOf } from '#domain/job_options'

const noLabels = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  const label = typeof value === 'string' ? leftOverLabel(value) : null
  if (!label) return
  field.report(`The text still says "${label}". Write what belongs there.`, 'labels', field)
})

const reason = () => vine.enum(keysOf(REJECTION_REASONS)).optional()

const messages = new SimpleMessagesProvider({
  'reason.enum': 'Choose a reason from the list, or none.',
  'message.maxLength': 'Write {{ max }} characters at most.',
  'notes.required': 'Tick at least one note.',
  'notes.array.minLength': 'Tick at least one note.',
  'notes.array.maxLength': 'Tick {{ max }} notes at most.',
})

/** What may go along with a rejection. All of it can be left out. */
export const explanationValidator = vine.compile(
  vine.object({
    reason: reason(),
    message: vine.string().trim().maxLength(REJECTION_LIMITS.message).use(noLabels()).optional(),
    /** "I have read this draft and send it as it is." */
    confirmed: vine.boolean().optional(),
  })
)
explanationValidator.messagesProvider = messages

export const rejectionDraftValidator = vine.compile(
  vine.object({
    notes: vine
      .array(vine.number().withoutDecimals().positive())
      .minLength(1)
      .maxLength(REJECTION_LIMITS.notes)
      .distinct(),
    reason: reason(),
  })
)
rejectionDraftValidator.messagesProvider = messages
