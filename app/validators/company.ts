import vine from '@vinejs/vine'
import { TEAM_ROLES } from '#domain/team_rights'

export const companyValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(2).maxLength(120),
    website: vine
      .string()
      .trim()
      .url({ require_protocol: true, protocols: ['http', 'https'] })
      .maxLength(255)
      .optional(),
    location: vine.string().trim().maxLength(120).optional(),
    about: vine.string().trim().maxLength(5000).optional(),
  })
)

export const invitationValidator = vine.compile(
  vine.object({
    email: vine.string().trim().email().normalizeEmail({ all_lowercase: true }),
    role: vine.enum(TEAM_ROLES),
  })
)

export const acceptInvitationValidator = vine.compile(
  vine.object({
    fullName: vine.string().trim().minLength(2).maxLength(120),
    password: vine
      .string()
      .minLength(10)
      .maxLength(128)
      .confirmed({ confirmationField: 'passwordConfirmation' }),
  })
)
