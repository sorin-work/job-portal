import vine from '@vinejs/vine'

const question = () => vine.number().withoutDecimals().min(0).max(1000)

/** The file next to it is checked by its content, see app/domain/media_file.ts. */
export const recordingValidator = vine.compile(
  vine.object({ question: question(), keep: vine.boolean().optional() })
)

export const speechValidator = vine.compile(vine.object({ question: question() }))
