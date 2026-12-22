import vine from '@vinejs/vine'

export const mockOutcomeValidator = vine.compile(
  vine.object({
    outcome: vine.enum(['matches', 'differs', 'failed', 'processing'] as const),
  })
)
