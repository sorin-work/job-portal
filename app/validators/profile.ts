import vine from '@vinejs/vine'

export const profileValidator = vine.compile(
  vine.object({
    fullName: vine.string().trim().minLength(2).maxLength(120),
    headline: vine.string().trim().maxLength(140).optional(),
    location: vine.string().trim().maxLength(120).optional(),
    phone: vine
      .string()
      .trim()
      .maxLength(40)
      .regex(/^[0-9+()\-.\s]*$/)
      .optional(),
    summary: vine.string().trim().maxLength(5000).optional(),
  })
)

export const cvValidator = vine.compile(
  vine.object({
    cv: vine.file({ size: '5mb', extnames: ['pdf'] }),
  })
)
