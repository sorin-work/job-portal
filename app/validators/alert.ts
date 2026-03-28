import vine from '@vinejs/vine'

export const alertValidator = vine.compile(
  vine.object({
    query: vine.string().trim().maxLength(1000),
    name: vine.string().trim().maxLength(120).optional(),
    frequency: vine.enum(['daily', 'weekly'] as const),
  })
)

export const alertFrequencyValidator = vine.compile(
  vine.object({
    frequency: vine.enum(['daily', 'weekly'] as const),
  })
)
