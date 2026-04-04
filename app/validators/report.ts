import vine from '@vinejs/vine'
import { REPORT_REASONS } from '#domain/reports'

export const reportValidator = vine.compile(
  vine.object({
    reason: vine.enum(Object.keys(REPORT_REASONS) as Array<keyof typeof REPORT_REASONS>),
    details: vine.string().trim().maxLength(2000).optional(),
  })
)
