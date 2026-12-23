import vine from '@vinejs/vine'
import { CURRENCIES } from '#domain/job_options'
import { REWARD_AMOUNT, STAY_DAYS } from '#domain/referrals'

export const referralOfferValidator = vine.compile(
  vine.object({
    amount: vine.number().withoutDecimals().range([REWARD_AMOUNT.min, REWARD_AMOUNT.max]),
    currency: vine.enum(CURRENCIES),
    stayDays: vine.number().withoutDecimals().range([STAY_DAYS.min, STAY_DAYS.max]),
  })
)

export const stayAnswerValidator = vine.compile(
  vine.object({ answer: vine.enum(['stayed', 'left'] as const) })
)
