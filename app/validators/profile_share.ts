import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import type { Infer } from '@vinejs/vine/types'
import {
  SHARE_LIMITS,
  SHARE_NAMES,
  SHARE_PARTS,
  readChoice,
  type ShareName,
  type SharePart,
} from '#domain/shared_profile'

const parts = Object.keys(SHARE_PARTS) as SharePart[]

// The end and what is in the line are checked in app/services/profile_sharing.ts.
export const profileShareValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(1).maxLength(SHARE_LIMITS.name),
    shownName: vine.enum(Object.keys(SHARE_NAMES) as ShareName[]),
    parts: vine.array(vine.enum(parts)).distinct().optional(),
    line: vine.string().trim().maxLength(SHARE_LIMITS.line).optional(),
    endsOn: vine.string().trim(),
  })
)
profileShareValidator.messagesProvider = new SimpleMessagesProvider(
  {
    'name.required': 'Give the link a name, so that you know it again.',
    'endsOn.required': 'Give the last day of the link.',
    'maxLength': 'Keep it under {{ max }} characters.',
  },
  {}
)

export function toShareInput(data: Infer<typeof profileShareValidator>) {
  return {
    name: data.name,
    shows: readChoice({
      name: data.shownName,
      ...Object.fromEntries((data.parts ?? []).map((part) => [part, true])),
    }),
    line: data.line ?? null,
    endsOn: data.endsOn,
  }
}
