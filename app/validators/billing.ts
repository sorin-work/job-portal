import vine from '@vinejs/vine'

export const choosePlanValidator = vine.compile(
  vine.object({ plan: vine.string().trim().maxLength(32) })
)
