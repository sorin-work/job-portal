import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import { ANSWER_KEYS, WORK_LIMITS } from '#domain/work_checks'

const id = () => vine.number().withoutDecimals().positive().max(2_147_483_647)

/** A zero byte would make the database refuse the row, and the others are never meant. */
const plainText = vine.createRule((value, _, field) => {
  // eslint-disable-next-line no-control-regex
  if (typeof value === 'string' && /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    field.report('The {{ field }} field has characters in it that cannot be shown', 'plain', field)
  }
})
const line = vine.createRule((value, _, field) => {
  if (typeof value === 'string' && /[\r\n]/.test(value)) {
    field.report('The {{ field }} field has to be one line', 'line', field)
  }
})

/**
 * Only opened by a person who clicks it, in their own browser. So an address
 * inside the company's network is fine, and anything but a page is not.
 */
const webAddress = vine.createRule((value, _, field) => {
  const url = typeof value === 'string' && URL.canParse(value) ? new URL(value) : null
  if (!url || !['https:', 'http:'].includes(url.protocol) || !url.hostname) {
    field.report('The {{ field }} field must be an address with https://', 'web_address', field)
  } else if (url.username || url.password) {
    field.report('The {{ field }} field must not have a password in it', 'web_address', field)
  } else if (url.href.length > WORK_LIMITS.url) {
    field.report('The {{ field }} field is too long', 'web_address', field)
  } else field.mutate(url.href, field)
})

const text = (most: number) => vine.string().trim().minLength(1).maxLength(most).use(plainText())

/** The same for a program and for a file. */
const piece = {
  id: text(WORK_LIMITS.id).use(line()),
  place_id: id().optional(),
  application_id: id().optional(),
  title: text(WORK_LIMITS.title).use(line()),
  text: text(WORK_LIMITS.text).optional(),
  url: vine.string().trim().maxLength(WORK_LIMITS.url).use(webAddress()).optional(),
}
/** The names a program may use. Another one is a typing mistake, and is refused. */
export const PIECE_FIELDS = Object.keys(piece)

const pieces = (most: number) =>
  vine.compile(vine.object({ pieces: vine.array(vine.object(piece)).minLength(1).maxLength(most) }))
export const requestPiecesValidator = pieces(WORK_LIMITS.request)
export const filePiecesValidator = pieces(WORK_LIMITS.file)

export const workFileValidator = vine.compile(
  vine.object({ csv: vine.string().maxLength(WORK_LIMITS.fileSize) })
)

export const workSettingsValidator = vine.compile(
  vine.object({
    criteria: vine
      .array(
        vine.object({
          name: text(WORK_LIMITS.criterionName),
          text: vine
            .string()
            .trim()
            .maxLength(WORK_LIMITS.criterionText)
            .use(plainText())
            .optional(),
        })
      )
      .minLength(1)
      .maxLength(WORK_LIMITS.criteria),
    share: vine.number().withoutDecimals().range([1, 100]),
    secondShare: vine.number().withoutDecimals().range([0, 100]),
    people: vine.array(id()).distinct().maxLength(500).optional(),
    colleagues: vine.array(id()).distinct().maxLength(500).optional(),
  })
)
workSettingsValidator.messagesProvider = new SimpleMessagesProvider(
  {
    'criteria.*.name.required': 'Give the criterion a name.',
    'criteria.*.name.minLength': 'Give the criterion a name.',
    'share.range': 'Enter a number from 1 to 100.',
    'secondShare.range': 'Enter a number from 0 to 100.',
    'share.number': 'Enter a number from 1 to 100.',
    'secondShare.number': 'Enter a number from 0 to 100.',
    'share.required': 'Enter a number from 1 to 100.',
    'secondShare.required': 'Enter a number from 0 to 100.',
  },
  {}
)

export const reviewValidator = vine.compile(
  vine.object({
    revision: id(),
    answers: vine
      .array(
        vine.object({
          answer: vine.enum(ANSWER_KEYS).optional(),
          remark: vine.string().trim().maxLength(WORK_LIMITS.remark).use(plainText()).optional(),
        })
      )
      .maxLength(WORK_LIMITS.criteria),
  })
)

export const replyValidator = vine.compile(vine.object({ reply: text(WORK_LIMITS.reply) }))
replyValidator.messagesProvider = new SimpleMessagesProvider(
  { 'reply.required': 'Write your answer first.', 'reply.minLength': 'Write your answer first.' },
  {}
)
