import type { HttpContext } from '@adonisjs/core/http'
import { talkForCandidate } from '#presenters/talk_presenter'
import {
  TalkRefused,
  askForOtherTimes,
  cancelTalk,
  findTalkForCandidate,
  pickTime,
} from '#services/talk_service'
import { readTalkForm, talkNoteValidator, talkPickValidator } from '#validators/talk'

/** The candidate's side of a talk: pick a time, move it, cancel it. */
export default class TalksController {
  async show({ inertia, params, auth, response }: HttpContext) {
    const talk = await findTalkForCandidate(auth.user!.id, params.id)
    // Going back in the browser must not show times that are gone.
    response.header('cache-control', 'private, no-store')
    return inertia.render('candidate/talk', { talk: await talkForCandidate(talk) })
  }

  async pick(ctx: HttpContext) {
    const { params, auth, session } = ctx
    const talk = await findTalkForCandidate(auth.user!.id, params.id)
    const form = await readTalkForm(ctx, talkPickValidator)
    if (!form) return this.#back(ctx, talk.id)
    const { slot, insteadOf, zone } = form
    return this.#answer(ctx, talk.id, async () => {
      const done = await pickTime(talk.id, { slotId: slot, insteadOf: insteadOf ?? null, zone })
      session.flash(
        'success',
        done === 'moved'
          ? 'The talk is moved. You get an email with the new time for your calendar.'
          : 'The talk is booked. You get an email with a file for your calendar.'
      )
    })
  }

  async cancel(ctx: HttpContext) {
    const { params, auth, session } = ctx
    const talk = await findTalkForCandidate(auth.user!.id, params.id)
    const form = await readTalkForm(ctx, talkNoteValidator)
    if (!form) return this.#back(ctx, talk.id)
    return this.#answer(ctx, talk.id, async () => {
      await cancelTalk(talk.id, 'candidate', form.note)
      session.flash('success', 'The talk is cancelled, and the company is told.')
    })
  }

  async noneFits(ctx: HttpContext) {
    const { params, auth, session } = ctx
    const talk = await findTalkForCandidate(auth.user!.id, params.id)
    const form = await readTalkForm(ctx, talkNoteValidator)
    if (!form) return this.#back(ctx, talk.id)
    return this.#answer(ctx, talk.id, async () => {
      await askForOtherTimes(talk.id, form.note ?? null)
      session.flash('success', 'The company is told. You get an email when there are other times.')
    })
  }

  async #answer(ctx: HttpContext, id: number, action: () => Promise<void>) {
    try {
      await action()
    } catch (error) {
      if (!(error instanceof TalkRefused)) throw error
      ctx.session.flash('error', error.message)
    }
    return this.#back(ctx, id)
  }

  #back({ response }: HttpContext, id: number) {
    return response.redirect().toPath(`/talks/${id}`)
  }
}
