import vine from '@vinejs/vine'

/** `replaces` is the `scoredAt` of the card on the page, if there is one. */
export const scoreNowValidator = vine.compile(
  vine.object({ replaces: vine.string().maxLength(40).optional() })
)

/** No score is "not enough to say", and has to be said: the field is required. */
export const scoreCorrectionValidator = vine.compile(
  vine.object({
    score: vine.number().withoutDecimals().range([1, 5]).nullable(),
    reason: vine.string().trim().maxLength(500).optional(),
  })
)
