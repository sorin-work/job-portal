import vine from '@vinejs/vine'

export const moderationReasonValidator = vine.compile(
  vine.object({
    reason: vine.string().trim().minLength(3).maxLength(500),
  })
)
