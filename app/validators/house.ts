import vine from '@vinejs/vine'
import { TEAM_MAIL_KEYS } from '#domain/house'

export const houseMailValidator = vine.compile(
  vine.object({
    topics: vine.array(vine.enum(TEAM_MAIL_KEYS)).distinct().optional(),
  })
)
