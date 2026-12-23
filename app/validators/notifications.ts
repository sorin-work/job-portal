import vine from '@vinejs/vine'
import { KIND_KEYS, WAYS, type NotificationKind, type Way } from '#domain/notification_kinds'
import { isTimeZone } from '#domain/availability'

const way = () => vine.enum(Object.keys(WAYS) as Way[]).optional()

export const notificationSettingsValidator = vine.compile(
  vine.object({
    choices: vine.object(
      Object.fromEntries(KIND_KEYS.map((kind) => [kind, way()])) as Record<
        NotificationKind,
        ReturnType<typeof way>
      >
    ),
    // Whatever the browser says. One we do not know is no reason to refuse.
    timeZone: vine
      .string()
      .maxLength(64)
      .transform((zone) => (isTimeZone(zone) ? zone : null))
      .optional(),
  })
)

export const readValidator = vine.compile(
  vine.object({ upTo: vine.number().positive().withoutDecimals() })
)
