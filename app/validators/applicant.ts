import vine from '@vinejs/vine'

export const noteValidator = vine.compile(
  vine.object({
    body: vine.string().trim().minLength(1).maxLength(5000),
  })
)

export const ratingValidator = vine.compile(
  vine.object({
    score: vine.number().withoutDecimals().range([1, 5]),
  })
)
