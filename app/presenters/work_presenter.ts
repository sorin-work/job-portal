import type Application from '#models/application'
import Engagement from '#models/engagement'
import Timesheet from '#models/timesheet'
import {
  canEdit,
  daysOf,
  engagementState,
  overLimit,
  submitFrom,
  type TimesheetStatus,
} from '#domain/engagements'
import { byRate, lineAmount } from '#domain/hourly_pay'
import { addDays, mondayOf, weeksBetween } from '#domain/weeks'
import { todayOf } from '#services/engagement_service'
import { amountFor, approvedDays, overLimitFor } from '#services/timesheet_service'

/** Who reads the page. The company does not see hours that were not submitted. */
type Side = 'contractor' | 'company'

const isShown = (sheet: Timesheet, side: Side) =>
  side === 'contractor' || sheet.status === 'submitted' || sheet.status === 'approved'

/** The terms, for both sides. `rates` have to be loaded. */
export function serializeEngagement(engagement: Engagement) {
  const today = todayOf(engagement)
  const { startsOn, endsOn } = engagement
  const day = today < startsOn ? startsOn : endsOn && today > endsOn ? endsOn : today
  return {
    id: engagement.id,
    title: engagement.title,
    state: engagementState(engagement, today),
    currency: engagement.currency,
    rate: engagement.rateOn(day),
    /** Decided already, for a day to come. */
    nextRate: engagement.ratesFrom.find(({ from }) => from > day) ?? null,
    weeklyLimitMinutes: engagement.weeklyLimitMinutes,
    startsOn,
    endsOn,
  }
}

/** `company` and `application.job` have to be loaded. */
export function engagementForContractor(engagement: Engagement) {
  return {
    ...serializeEngagement(engagement),
    company: engagement.company.name,
    client: engagement.application.job.client,
  }
}

/** `application` has to be loaded. */
export function engagementForCompany(engagement: Engagement, viewerId: number) {
  return {
    ...serializeEngagement(engagement),
    name: engagement.application.candidateName,
    applicationId: engagement.applicationId,
    isOwn: engagement.contractorId === viewerId,
    isGone: engagement.contractorId === null,
  }
}

/** One line per week. Null for minutes and amount means that there is nothing to show yet. */
export function weekRow(
  engagement: Engagement,
  monday: string,
  allSheets: Timesheet[],
  side: Side
) {
  const sheets = allSheets.filter((sheet) => sheet.weekStartsOn === monday)
  const approved = sheets.filter(({ status }) => status === 'approved')
  const [first] = sheets
  const known = side === 'company' && first?.status === 'draft' ? undefined : first
  const counted = approved.length ? approved : known && isShown(known, side) ? [known] : []
  const minutes = counted.reduce((sum, sheet) => sum + sheet.minutes, 0)
  const pending = sheets.find((sheet) => sheet.isCorrection && sheet.status !== 'approved')
  return {
    monday,
    // What the company opens; the contractor opens the week.
    sheetId: known?.id ?? null,
    status: (known?.status ?? null) as TimesheetStatus | null,
    minutes: counted.length ? minutes : null,
    amount: counted.length
      ? counted.reduce((sum, sheet) => sum + amountFor(engagement, sheet, sheets), 0)
      : null,
    overLimit: overLimit(minutes, counted[0]?.weeklyLimitMinutes ?? engagement.weeklyLimitMinutes),
    corrected: approved.length > 1,
    correction:
      pending && (side === 'contractor' || pending.status !== 'draft')
        ? { status: pending.status, sheetId: pending.id }
        : null,
  }
}

export type WeekRow = ReturnType<typeof weekRow>

const WEEKS_PER_PAGE = 15

/** The weeks of an engagement up to the current one, newest first. */
export async function weeksPage(engagement: Engagement, page: number, side: Side) {
  const today = todayOf(engagement)
  const until = engagement.endsOn !== null && engagement.endsOn < today ? engagement.endsOn : today
  const mondays = weeksBetween(engagement.startsOn, until)
  const shown = mondays.slice((page - 1) * WEEKS_PER_PAGE, page * WEEKS_PER_PAGE)
  const sheets = shown.length
    ? await Timesheet.query()
        .where('engagement_id', engagement.id)
        .whereIn('week_starts_on', shown)
        .orderBy('correction', 'asc')
        .preload('days')
    : []
  return {
    weeks: shown.map((monday) => weekRow(engagement, monday, sheets, side)),
    meta: {
      currentPage: page,
      lastPage: Math.max(1, Math.ceil(mondays.length / WEEKS_PER_PAGE)),
    },
  }
}

/** A sheet with its days, for whoever may see it. */
export function serializeSheet(
  engagement: Engagement,
  sheet: Timesheet,
  sheets: Timesheet[],
  side: Side
) {
  const shown = isShown(sheet, side)
  const before = approvedDays(sheets.filter((other) => other.correction < sheet.correction))
  const rate = (day: { day: string; rate: number | null }) => day.rate ?? engagement.rateOn(day.day)
  return {
    id: sheet.id,
    version: sheet.version,
    status: sheet.status,
    correction: sheet.correction,
    monday: sheet.weekStartsOn,
    days: shown
      ? sheet.days.map((day) => ({
          day: day.day,
          minutes: day.minutes,
          note: day.note,
          rate: rate(day),
          /** What was approved for this day before this correction. */
          before: before.get(day.day) ?? 0,
        }))
      : [],
    minutes: shown ? sheet.minutes : null,
    amount: shown ? amountFor(engagement, sheet, sheets) : null,
    // For a correction the sum is worked out from the whole week, see amountFor.
    lines:
      shown && !sheet.isCorrection
        ? byRate(sheet.days.map((day) => ({ minutes: day.minutes, rate: rate(day) }))).map(
            (line) => ({ ...line, amount: lineAmount(line.minutes, line.rate) })
          )
        : [],
    overLimit: shown ? overLimitFor(engagement, sheet, sheets) : 0,
    weeklyLimitMinutes: sheet.weeklyLimitMinutes ?? engagement.weeklyLimitMinutes,
    correctionReason: shown ? sheet.correctionReason : null,
    returnReason: sheet.returnReason,
    submittedAt: sheet.submittedAt?.toISO() ?? null,
    approvedAt: sheet.approvedAt?.toISO() ?? null,
  }
}

export type SheetProps = ReturnType<typeof serializeSheet>

/** The week as its contractor sees and edits it. */
export function weekForContractor(engagement: Engagement, monday: string, sheets: Timesheet[]) {
  const today = todayOf(engagement)
  const [sheet] = sheets
  const pending = sheets.find((other) => other.isCorrection && other.status !== 'approved')
  const from = submitFrom(engagement, monday)!
  const approved = approvedDays(sheets)
  const days = daysOf(engagement, monday)
  const lastDay =
    engagement.endsOn !== null && engagement.endsOn < today ? engagement.endsOn : today
  const previous = addDays(monday, -7)
  const next = addDays(monday, 7)
  return {
    monday,
    days: days.map((day) => ({ day, isFuture: day > today })),
    submitFrom: from,
    canSubmit: today >= from,
    canEdit: !sheet || canEdit(sheet.status),
    sheet: sheet ? serializeSheet(engagement, sheet, sheets, 'contractor') : null,
    corrections: sheets
      .filter((other) => other.isCorrection)
      .map((other) => serializeSheet(engagement, other, sheets, 'contractor')),
    canCorrect: sheet?.status === 'approved' && (!pending || canEdit(pending.status)),
    /** Minutes of each day as approved so far. */
    approved: Object.fromEntries(approved),
    previous: previous >= mondayOf(engagement.startsOn) ? previous : null,
    next: next <= mondayOf(lastDay) ? next : null,
  }
}

/** A line about it for the pages of an application: the latest engagement. */
export async function engagementNote(application: Application) {
  const engagement = await Engagement.query()
    .where('application_id', application.id)
    .orderBy('starts_on', 'desc')
    .orderBy('id', 'desc')
    .first()
  return {
    engagement: engagement && {
      id: engagement.id,
      title: engagement.title,
      state: engagementState(engagement, todayOf(engagement)),
      startsOn: engagement.startsOn,
      endsOn: engagement.endsOn,
    },
    canStart: application.status === 'hired' && application.candidateId !== null,
  }
}

export type EngagementNoteProps = Awaited<ReturnType<typeof engagementNote>>
