import vine from '@vinejs/vine'

const month = () => vine.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/)

/** Months in UTC, both included. */
export const auditorPeriodValidator = vine.compile(vine.object({ from: month(), to: month() }))
