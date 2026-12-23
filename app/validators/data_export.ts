import vine from '@vinejs/vine'

/** The password once more: a session that somebody left open is not enough for this. */
export const passwordAgainValidator = vine.compile(
  vine.object({ password: vine.string().maxLength(128) })
)
