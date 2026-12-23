import type { HttpContext } from '@adonisjs/core/http'
import { Exception } from '@adonisjs/core/exceptions'
import { isCalendarDate } from '#domain/availability'
import { daysOf } from '#domain/engagements'
import { mondayOf } from '#domain/weeks'
import { engagementForContractor, weekForContractor } from '#presenters/work_presenter'
import { WorkRefused, findForContractor, todayOf } from '#services/engagement_service'
import {
  WeekInvalid,
  discardCorrection,
  saveCorrection,
  saveWeek,
  sheetsOf,
  takeBack,
} from '#services/timesheet_service'
import { correctionValidator, weekValidator } from '#validators/engagement'

/** One week of one's own: entering time, handing it in, correcting it later. */
export default class WeeksController {
  async show(ctx: HttpContext) {
    const { engagement, monday } = await findWeek(ctx)
    return ctx.inertia.render('candidate/work/week', {
      engagement: engagementForContractor(engagement),
      week: weekForContractor(engagement, monday, await sheetsOf(engagement.id, monday)),
    })
  }

  async update(ctx: HttpContext) {
    const { session } = ctx
    return changeWeek(ctx, async (id, monday) => {
      const data = await readForm(ctx, weekValidator)
      const submit = data.submit ?? false
      await saveWeek(
        id,
        ctx.auth.user!,
        monday,
        data.days.map(({ day, time, note }) => ({ day, time: time ?? '', note: note ?? '' })),
        submit
      )
      session.flash('success', submit ? 'Submitted. The company can look at it now.' : 'Saved.')
    })
  }

  async takeBack(ctx: HttpContext) {
    return changeWeek(ctx, async (id, monday) => {
      await takeBack(id, ctx.auth.user!, monday)
      ctx.session.flash('success', 'You have it back. Submit it again when it is right.')
    })
  }

  async correct(ctx: HttpContext) {
    return changeWeek(ctx, async (id, monday) => {
      const data = await readForm(ctx, correctionValidator)
      const submit = data.submit ?? false
      await saveCorrection(
        id,
        ctx.auth.user!,
        monday,
        data.days.map(({ day, time }) => ({ day, time: time ?? '' })),
        data.reason,
        submit
      )
      ctx.session.flash(
        'success',
        submit ? 'Correction submitted. Until it is approved, the old hours count.' : 'Saved.'
      )
    })
  }

  async discard(ctx: HttpContext) {
    return changeWeek(ctx, async (id, monday) => {
      await discardCorrection(id, ctx.auth.user!, monday)
      ctx.session.flash('success', 'Correction discarded. The approved hours stay as they are.')
    })
  }
}

/** A week that is part of an engagement of the signed-in person and has begun. */
async function findWeek({ auth, params }: HttpContext) {
  const engagement = await findForContractor(auth.user!.id, params.id)
  const monday = String(params.monday)
  const exists =
    isCalendarDate(monday) &&
    monday === mondayOf(monday) &&
    monday <= todayOf(engagement) &&
    daysOf(engagement, monday).length > 0
  if (!exists) throw new Exception('No such week', { status: 404, code: 'E_WEEK_NOT_FOUND' })
  return { engagement, monday }
}

/**
 * Validated by hand: the default puts the whole form into the session, which
 * is a cookie and too small for a week of notes. The page keeps what was typed.
 */
async function readForm<Data>(
  { request }: HttpContext,
  validator: { tryValidate(data: unknown): Promise<[any, null] | [null, Data]> }
): Promise<NonNullable<Data>> {
  const [error, data] = await validator.tryValidate(request.all())
  if (error) {
    const messages = error.messages as Array<{ field: string; message: string }>
    throw new WeekInvalid(Object.fromEntries(messages.map((m) => [m.field, m.message])))
  }
  return data!
}

async function changeWeek(
  ctx: HttpContext,
  work: (engagementId: number, monday: string) => Promise<void>
) {
  const { engagement, monday } = await findWeek(ctx)
  try {
    await work(engagement.id, monday)
  } catch (error) {
    if (error instanceof WeekInvalid) ctx.session.flashErrors(error.errors)
    else if (error instanceof WorkRefused) ctx.session.flash('error', error.message)
    else throw error
  }
  return ctx.response.redirect().toPath(`/work/${engagement.id}/weeks/${monday}`)
}
