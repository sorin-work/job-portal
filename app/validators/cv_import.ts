import vine, { SimpleMessagesProvider, errors as vineErrors } from '@vinejs/vine'
import { findAnswer } from '#domain/cv_answer'
import { BASIC_LIMITS } from '#domain/cv_import'
import { PROFILE_LIMITS } from '#domain/profile'

/**
 * For the answer of the model. It only has to be a profile at all: asking
 * again costs another minute, and readAnswer in app/domain/cv_import.ts drops
 * what is wrong in it entry by entry.
 */
export const cvAnswerValidator = {
  async validate(value: unknown) {
    const answer = findAnswer(value)
    if (answer) return answer
    throw new vineErrors.E_VALIDATION_ERROR([
      { field: '', rule: 'object', message: 'it is not an object with the fields asked for.' },
    ])
  },
}

const text = (max: number) => vine.string().trim().maxLength(max).optional()

/** What is in `values` is checked by the validators of the profile form. */
const entries = (max: number) =>
  vine
    .array(
      vine.object({
        /** From the page; errors go back under it. */
        key: vine.string().regex(/^[a-z]{1,8}\d{1,3}$/),
        /** The entry of the profile to change. Without one it is added. */
        replaces: vine.number().positive().withoutDecimals().optional(),
        values: vine.object({}).allowUnknownProperties(),
      })
    )
    .maxLength(max)

export const cvImportSaveValidator = vine.compile(
  vine.object({
    id: vine.number(),
    basics: vine.object({
      headline: text(BASIC_LIMITS.headline),
      location: text(BASIC_LIMITS.location),
      summary: text(BASIC_LIMITS.summary),
    }),
    skills: entries(PROFILE_LIMITS.skills),
    experiences: entries(PROFILE_LIMITS.experiences),
    educations: entries(PROFILE_LIMITS.educations),
    /** Keys only: a link is taken as it was found, or not at all. */
    links: vine
      .array(vine.string().regex(/^link\d{1,2}$/))
      .maxLength(PROFILE_LIMITS.links)
      .optional(),
  })
)
cvImportSaveValidator.messagesProvider = new SimpleMessagesProvider({
  maxLength: 'Keep it under {{ max }} characters.',
})

export type CvImportChoice = Awaited<ReturnType<typeof cvImportSaveValidator.validate>>
