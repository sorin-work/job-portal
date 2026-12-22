import vine from '@vinejs/vine'
import { guideFields } from '#validators/interview'

/** `base` is the version that was on the page, 0 for the first one. */
export const generalGuideValidator = vine.compile(
  vine.object({
    enabled: vine.boolean(),
    base: vine.number().withoutDecimals().min(0),
    ...guideFields().getProperties(),
  })
)
