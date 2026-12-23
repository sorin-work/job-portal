import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import type { FieldContext } from '@vinejs/vine/types'
import { STEP_KINDS, STEP_LIMITS, isText } from '#domain/project_start'
import { keysOf } from '#domain/job_options'

const title = () => vine.string().trim().minLength(3).maxLength(STEP_LIMITS.title)
const note = () => vine.string().trim().maxLength(STEP_LIMITS.note).optional()

/** Texts are long, and everything else says in a few lines what is meant. */
const lengthForKind = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  const isNote = !isText(field.parent.kind)
  if (typeof value === 'string' && isNote && value.length > STEP_LIMITS.note) {
    field.report(`Keep it under ${STEP_LIMITS.note} characters.`, 'maxLength', field)
  }
})

export const newStepValidator = vine.compile(
  vine.object({
    kind: vine.enum(keysOf(STEP_KINDS)),
    title: title(),
    body: vine
      .string()
      .trim()
      .maxLength(STEP_LIMITS.text)
      .use(lengthForKind())
      .optional()
      .requiredWhen('kind', 'in', ['read', 'sign']),
    skillTestId: vine
      .number()
      .withoutDecimals()
      .positive()
      .max(2_147_483_647)
      .optional()
      .requiredWhen('kind', '=', 'test'),
    tickedBy: vine
      .enum(['person', 'company'] as const)
      .optional()
      .requiredWhen('kind', '=', 'todo'),
    /** Whether those who are ready have to do it as well. */
    forReady: vine.boolean().optional(),
  })
)

/** The kind stays what it is, so the controller picks one of these by it. */
export const textStepValidator = vine.compile(
  vine.object({
    title: title(),
    body: vine.string().trim().minLength(1).maxLength(STEP_LIMITS.text),
    revision: vine.number().withoutDecimals().positive(),
    /** Whether those who are through with the old text have to go through the new one. */
    again: vine.boolean().optional(),
  })
)
export const plainStepValidator = vine.compile(
  vine.object({
    title: title(),
    body: note(),
    revision: vine.number().withoutDecimals().positive(),
    again: vine.boolean().optional(),
  })
)

export const moveStepValidator = vine.compile(
  vine.object({ direction: vine.enum(['up', 'down'] as const) })
)

export const tickValidator = vine.compile(vine.object({ done: vine.boolean() }))

export const waiveValidator = vine.compile(vine.object({ waived: vine.boolean() }))

export const checkDocumentValidator = vine.compile(
  vine.object({
    accepted: vine.boolean(),
    reason: vine
      .string()
      .trim()
      .minLength(3)
      .maxLength(STEP_LIMITS.reason)
      .optional()
      .requiredWhen('accepted', '=', false),
  })
)

export const readStepValidator = vine.compile(
  vine.object({ revision: vine.number().withoutDecimals().positive() })
)

export const signStepValidator = vine.compile(
  vine.object({
    agree: vine.accepted(),
    name: vine.string().trim().minLength(2).maxLength(STEP_LIMITS.name),
    hash: vine.string().fixedLength(64),
  })
)

export const documentValidator = vine.compile(
  vine.object({
    document: vine.file({ size: '10mb', extnames: ['pdf', 'jpg', 'jpeg', 'png'] }),
  })
)

const stepMessages = new SimpleMessagesProvider(
  {
    'title.required': 'Give it a title.',
    'title.minLength': 'Give it a title.',
    'body.required': 'Write the text.',
    'body.minLength': 'Write the text.',
    'skillTestId.required': 'Choose a test.',
    'tickedBy.required': 'Choose who ticks it.',
    'tickedBy.enum': 'Choose who ticks it.',
  },
  { body: 'text' }
)
newStepValidator.messagesProvider = stepMessages
textStepValidator.messagesProvider = stepMessages
plainStepValidator.messagesProvider = stepMessages
checkDocumentValidator.messagesProvider = new SimpleMessagesProvider({
  'reason.required': 'Write the reason. They read it.',
  'reason.minLength': 'Write the reason. They read it.',
})
signStepValidator.messagesProvider = new SimpleMessagesProvider({
  'agree.accepted': 'Tick the box if you agree to the text.',
  'name.required': 'Type your full name.',
  'name.minLength': 'Type your full name.',
})
documentValidator.messagesProvider = new SimpleMessagesProvider({
  'document.required': 'Choose a file.',
  'document.file': 'Choose a file.',
  'document.file.size': 'The file is larger than 10 MB.',
  'document.file.extname': 'Choose a PDF, JPEG or PNG file.',
})
