import vine from '@vinejs/vine'
import { CHAT_ADDRESS_MAX, CHAT_EVENT_KEYS, readChatAddress } from '#domain/chat'

/** What it reports never repeats the address. */
const chatAddress = vine.createRule((value, _, field) => {
  const read = readChatAddress(String(value))
  if ('problem' in read) field.report(read.problem, 'chatAddress', field)
  else field.mutate(read, field)
})

const url = vine
  .string()
  .trim()
  .maxLength(CHAT_ADDRESS_MAX)
  .use(chatAddress())
  .transform((value) => value as unknown as { service: 'slack' | 'teams'; url: string })
const events = vine.array(vine.enum(CHAT_EVENT_KEYS)).minLength(1).distinct()

export const newChatValidator = vine.compile(
  vine.object({
    url,
    events,
    /** Without one it is for all adverts that have none of their own. */
    jobId: vine.number().withoutDecimals().positive().max(2_147_483_647).optional(),
  })
)

/** Without an address the old one stays, because the form cannot show it. */
export const chatValidator = vine.compile(vine.object({ url: url.clone().optional(), events }))
