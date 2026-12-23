import type { HttpContext } from '@adonisjs/core/http'
import type Timesheet from '#models/timesheet'
import { orRefuse } from '#controllers/employer/engagements_controller'
import { engagementForCompany, serializeSheet } from '#presenters/work_presenter'
import { audit } from '#services/audit'
import type { AuditAction } from '#domain/audit'
import {
  approveSheet,
  askForCorrection,
  findSheetForCompany,
  sendBack,
  sheetsOf,
} from '#services/timesheet_service'
import { approveValidator, askCorrectionValidator, sendBackValidator } from '#validators/engagement'

/**
 * A submitted week. Everybody who works for the company may decide about it,
 * as they may about applicants, except for their own hours.
 */
export default class TimesheetsController {
  async show({ inertia, params, company, auth, response, session }: HttpContext) {
    const sheet = await findSheetForCompany(company.id, params.id)
    if (sheet.status === 'draft') {
      session.flash('error', 'The contractor has taken this week back to change it.')
      return response.redirect().toPath('/employer/work')
    }
    const { engagement } = sheet
    const sheets = await sheetsOf(engagement.id, sheet.weekStartsOn)
    const visible = sheets.filter(({ status }) => status !== 'draft')
    const approver = sheet.approvedBy
    return inertia.render('employer/work/week', {
      engagement: engagementForCompany(engagement, auth.user!.id),
      sheet: serializeSheet(engagement, sheet, sheets, 'company'),
      approvedBy: sheet.approvedAt ? (approver?.fullName ?? 'Former member') : null,
      /** The week and its corrections, when there is more than this one. */
      others: visible
        .filter(({ id }) => id !== sheet.id)
        .map((other) => ({
          id: other.id,
          correction: other.correction,
          status: other.status,
          minutes: other.status === 'returned' ? null : other.minutes,
        })),
      canAskForCorrection:
        engagement.contractorId !== null && sheets.every(({ status }) => status === 'approved'),
    })
  }

  async approve(ctx: HttpContext) {
    const { request, params, company, auth, session, response } = ctx
    const sheet = await findSheetForCompany(company.id, params.id)
    const { version, acceptOverLimit = false } = await request.validateUsing(approveValidator)
    const approved = await orRefuse(ctx, () =>
      approveSheet(sheet, auth.user!, { version, acceptOverLimit })
    )
    if (!approved) return response.redirect().toPath(`/employer/work/weeks/${sheet.id}`)
    await record(ctx, 'work.week_approve', sheet, {
      minutes: approved.minutes,
      amount: approved.amount,
    })
    session.flash('success', 'Approved and locked. The contractor gets an email.')
    return response.redirect().toPath('/employer/work')
  }

  async sendBack(ctx: HttpContext) {
    const { request, params, company, auth, session, response } = ctx
    const sheet = await findSheetForCompany(company.id, params.id)
    const seen = await request.validateUsing(sendBackValidator)
    const done = await orRefuse(ctx, async () => {
      await sendBack(sheet, auth.user!, seen)
      return true
    })
    if (!done) return response.redirect().toPath(`/employer/work/weeks/${sheet.id}`)
    await record(ctx, 'work.week_return', sheet)
    session.flash('success', 'Sent back. The contractor gets an email with your reason.')
    return response.redirect().toPath('/employer/work')
  }

  async askForCorrection(ctx: HttpContext) {
    const { request, params, company, auth, session, response } = ctx
    const sheet = await findSheetForCompany(company.id, params.id)
    const { reason } = await request.validateUsing(askCorrectionValidator)
    const done = await orRefuse(ctx, async () => {
      await askForCorrection(sheet, auth.user!, reason)
      return true
    })
    if (done) {
      await record(ctx, 'work.correction_ask', sheet)
      session.flash('success', 'The contractor gets an email with what you wrote.')
    }
    return response.redirect().toPath(`/employer/work/weeks/${sheet.id}`)
  }
}

function record(
  ctx: HttpContext,
  action: AuditAction,
  sheet: Timesheet,
  meta: Record<string, unknown> = {}
) {
  return audit(ctx, action, {
    companyId: ctx.company.id,
    subject: { type: 'timesheet', id: sheet.id },
    meta: {
      engagement: sheet.engagementId,
      week: sheet.weekStartsOn,
      ...(sheet.isCorrection && { correction: sheet.correction }),
      ...meta,
    },
  })
}
