import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import type { FieldContext } from '@vinejs/vine/types'
import type { HttpContext } from '@adonisjs/core/http'
import { isTimeZone } from '#domain/availability'
import { TALK_LIMITS, TALK_MINUTES, TALK_PLACES, type TalkPlace } from '#domain/talk'

const timeZone = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (!isTimeZone(value)) field.report('Choose a time zone from the list.', 'timeZone', field)
})

const id = () => vine.number().withoutDecimals().range([1, 2_147_483_647])

/** The times as typed. What they mean, and whether they exist, is said by readTimes. */
const times = () => ({
  zone: vine.string().use(timeZone()),
  times: vine
    .array(
      vine.object({
        date: vine.string().maxLength(10),
        time: vine.string().maxLength(8),
        turn: vine.enum(['first', 'second'] as const).optional(),
      })
    )
    .minLength(1)
    .maxLength(TALK_LIMITS.times),
})

const details = () => ({
  placeKind: vine.enum(Object.keys(TALK_PLACES) as TalkPlace[]),
  place: vine.string().trim().minLength(1).maxLength(2000),
  people: vine.array(id()).minLength(1).maxLength(TALK_LIMITS.people).distinct(),
  message: vine.string().trim().maxLength(TALK_LIMITS.message).optional(),
})

export const talkValidator = vine.compile(
  vine.object({ ...times(), ...details(), minutes: vine.number().in([...TALK_MINUTES]) })
)

export const talkDetailsValidator = vine.compile(vine.object(details()))

export const talkTimesValidator = vine.compile(
  vine.object({ ...times(), insteadOf: id().optional() })
)

export const talkPickValidator = vine.compile(
  vine.object({ slot: id(), insteadOf: id().optional(), zone: vine.string().use(timeZone()) })
)

export const talkNoteValidator = vine.compile(
  vine.object({ note: vine.string().trim().maxLength(TALK_LIMITS.note).optional() })
)

const messages = new SimpleMessagesProvider({
  'people.required': 'Choose who takes part.',
  'people.array.minLength': 'Choose who takes part.',
  'times.required': 'Add at least one time.',
  'times.array.minLength': 'Add at least one time.',
  'slot.required': 'Choose one of the times.',
})
talkValidator.messagesProvider = messages
talkDetailsValidator.messagesProvider = messages
talkTimesValidator.messagesProvider = messages
talkPickValidator.messagesProvider = messages

/**
 * What the form says, or null after telling the page what is wrong. Checked
 * by hand: the default puts the whole form into the session, which is a
 * cookie and too small for it. The page keeps what was typed.
 */
export async function readTalkForm<Form>(
  { request, session }: HttpContext,
  validator: { tryValidate: (data: unknown) => Promise<[{ messages: any }, null] | [null, Form]> }
): Promise<Form | null> {
  const [error, data] = await validator.tryValidate(request.all())
  if (!error) return data
  const wrong = error.messages as Array<{ field: string; message: string }>
  // One message for a row of the form, not one for each of its fields.
  const field = (name: string) =>
    name.replace(/^(times|people)\.(\d+).*$/, (_, list, row) =>
      list === 'times' ? `times.${row}` : 'people'
    )
  session.flashErrors(Object.fromEntries(wrong.map((m) => [field(m.field), m.message])))
  return null
}
