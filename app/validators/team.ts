import vine from '@vinejs/vine'
import { TEAM_ROLES } from '#domain/team_rights'

const ids = () => vine.array(vine.number().withoutDecimals().positive()).maxLength(2000)

/** `adverts` is for a role that only sees the adverts given to it. */
export const memberRoleValidator = vine.compile(
  vine.object({ role: vine.enum(TEAM_ROLES), adverts: ids().optional() })
)

/** Who has an advert or an applicant. Nobody is an answer as well. */
export const membersValidator = vine.compile(vine.object({ members: ids().optional() }))
