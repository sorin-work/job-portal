import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import {
  CASE_ANSWER_MAX,
  CASE_FILE_MEGABYTES,
  CASE_MINUTES,
  CASE_POINTS,
  CASE_TEXT_MAX,
  CASE_TITLE_MAX,
  DOCUMENT_TEXT_MAX,
  DOCUMENT_TITLE_MAX,
  LEVEL_REASON_MAX,
  POINT_TEXT_MAX,
  POINT_TITLE_MAX,
  WAY_ANSWERS,
} from '#domain/written_case'

const TOO_LONG = `A case takes ${CASE_MINUTES.min} to ${CASE_MINUTES.max} minutes. Longer than two hours is work, and work is paid.`
const pdf = () => vine.file({ size: `${CASE_FILE_MEGABYTES}mb`, extnames: ['pdf'] })

const messages = new SimpleMessagesProvider({
  'title.required': 'Write a title.',
  'title.minLength': 'Write a title of at least {{ min }} characters.',
  'title.maxLength': 'Write {{ max }} characters at most.',
  'text.required': 'Write the task.',
  'text.minLength': 'Write at least {{ min }} characters.',
  'text.maxLength': 'Write {{ max }} characters at most.',
  'minutes.required': TOO_LONG,
  'minutes.number': TOO_LONG,
  'minutes.withoutDecimals': 'Write whole minutes.',
  'minutes.range': TOO_LONG,
  'points.required': 'Write down at least one thing that a good answer shows.',
  'points.array.minLength': 'Write down at least one thing that a good answer shows.',
  'points.array.maxLength': 'Write down {{ max }} points at most.',
  'points.*.title.required': 'Say what a good answer shows, or remove this point.',
  'points.*.title.maxLength': 'Write {{ max }} characters at most.',
  'points.*.lookFor.maxLength': 'Write {{ max }} characters at most.',
  'body.required': 'Paste the text.',
  'body.maxLength': 'Paste {{ max }} characters at most, or upload a PDF.',
  'file.required': 'Choose a file.',
  'file.file.size': `Choose a file of at most ${CASE_FILE_MEGABYTES} MB.`,
  'file.file.extname':
    'This is not a PDF, whatever its name says. Other programs can save or print as PDF.',
})

export const writtenCaseValidator = vine.compile(
  vine.object({
    enabled: vine.boolean().optional(),
    title: vine.string().trim().minLength(3).maxLength(CASE_TITLE_MAX),
    text: vine.string().trim().minLength(20).maxLength(CASE_TEXT_MAX),
    minutes: vine.number().withoutDecimals().range([CASE_MINUTES.min, CASE_MINUTES.max]),
    points: vine
      .array(
        vine.object({
          title: vine.string().trim().maxLength(POINT_TITLE_MAX),
          lookFor: vine.string().trim().maxLength(POINT_TEXT_MAX).optional(),
        })
      )
      .minLength(CASE_POINTS.min)
      .maxLength(CASE_POINTS.max),
    suggestsScores: vine.boolean().optional(),
  })
)

const documentTitle = () => vine.string().trim().minLength(1).maxLength(DOCUMENT_TITLE_MAX)

export const textDocumentValidator = vine.compile(
  vine.object({
    title: documentTitle(),
    body: vine.string().trim().maxLength(DOCUMENT_TEXT_MAX),
  })
)

export const fileDocumentValidator = vine.compile(
  vine.object({ title: documentTitle(), file: pdf() })
)

export const caseFileValidator = vine.compile(vine.object({ file: pdf() }))

/** Without a text the one that is stored counts; null is an empty one. */
export const caseAnswerValidator = vine.compile(
  vine.object({ text: vine.string().maxLength(CASE_ANSWER_MAX).nullable().optional() })
)

export const caseTrialValidator = vine.compile(
  vine.object({
    text: vine.string().trim().maxLength(CASE_ANSWER_MAX),
    point: vine
      .number()
      .withoutDecimals()
      .range([0, CASE_POINTS.max - 1]),
  })
)

export const wayAnswerValidator = vine.compile(vine.object({ answer: vine.enum(WAY_ANSWERS) }))

/** `replaces` is the round of the suggestions on the page, if there are some. */
export const suggestNowValidator = vine.compile(
  vine.object({ replaces: vine.number().withoutDecimals().positive().optional() })
)

/** No level is "not enough to say", and has to be said: the field is required. */
export const caseLevelValidator = vine.compile(
  vine.object({
    level: vine.number().withoutDecimals().range([1, 5]).nullable(),
    reason: vine.string().trim().maxLength(LEVEL_REASON_MAX).optional(),
  })
)

for (const validator of [
  writtenCaseValidator,
  textDocumentValidator,
  fileDocumentValidator,
  caseFileValidator,
]) {
  validator.messagesProvider = messages
}
