import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import type { FieldContext } from '@vinejs/vine/types'
import { LABEL_LIMITS, cleanLabel, labelProblem } from '#domain/labels'

const labelName = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (typeof value !== 'string') return
  const problem = labelProblem(value)
  if (problem) field.report(problem, 'labelName', field)
  else field.mutate(cleanLabel(value), field)
})

/** The largest id a table can have. */
const id = () => vine.number().withoutDecimals().positive().max(2_147_483_647)

const name = () => vine.string().maxLength(200).use(labelName())

export const labelValidator = vine.compile(vine.object({ name: name() }))

/** For several applicants in one step. */
export const labelManyValidator = vine.compile(
  vine.object({
    name: name(),
    people: vine.array(id()).minLength(1).maxLength(LABEL_LIMITS.people),
    off: vine.boolean().optional(),
  })
)

export const mergeValidator = vine.compile(vine.object({ into: id() }))

const messagesProvider = new SimpleMessagesProvider({
  'name.required': 'Write a name for the label.',
  'name.maxLength': `Keep the name to ${LABEL_LIMITS.name} characters.`,
  'people.minLength': 'Tick at least one applicant.',
  'people.required': 'Tick at least one applicant.',
})
labelValidator.messagesProvider = messagesProvider
labelManyValidator.messagesProvider = messagesProvider
