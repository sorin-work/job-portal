import vine from '@vinejs/vine'

const password = vine.string().minLength(10).maxLength(128)

export const registerValidator = vine.compile(
  vine.object({
    fullName: vine.string().trim().minLength(2).maxLength(120),
    email: vine
      .string()
      .trim()
      .email()
      .normalizeEmail({ all_lowercase: true })
      .unique(async (db, value) => {
        const row = await db.from('users').where('email', value).first()
        return !row
      }),
    password: password.clone().confirmed({ confirmationField: 'passwordConfirmation' }),
    accountType: vine.enum(['candidate', 'employer'] as const),
  })
)

export const loginValidator = vine.compile(
  vine.object({
    email: vine.string().trim().email().normalizeEmail({ all_lowercase: true }),
    password: vine.string().maxLength(128),
  })
)
