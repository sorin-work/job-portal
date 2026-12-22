import type { HttpContext } from '@adonisjs/core/http'
import { VIDEO_PART_BYTES, VIDEO_TEXT_MAX } from '#domain/video_answer'
import { videoRequestForCandidate } from '#presenters/video_answer_presenter'
import {
  VideoRefused,
  addPart,
  agree,
  deleteAnswer,
  findForCandidate,
  finishUpload,
  sendAnswers,
  startUpload,
  writeAnswer,
} from '#services/video_answer_service'
import { videoUploadValidator, writtenAnswerValidator } from '#validators/video_answer'

/**
 * The candidate's side of the video answers. A recording is sent in parts
 * with fetch, so those three answer with JSON; the rest are forms.
 */
export default class VideoAnswersController {
  async show({ inertia, params, auth, response }: HttpContext) {
    const request = await findForCandidate(auth.user!.id, params.id)
    // Going back in the browser must not show a video that is deleted.
    response.header('cache-control', 'private, no-store')
    return inertia.render('candidate/video_answers', {
      request: videoRequestForCandidate(request),
    })
  }

  async agree(ctx: HttpContext) {
    const { params, auth, request, session } = ctx
    const asked = await findForCandidate(auth.user!.id, params.id)
    if (request.input('consent') !== true) {
      session.flash('error', 'Please agree first, or answer in writing.')
      return this.#back(ctx, asked.id)
    }
    return this.#form(ctx, asked.id, () => agree(asked, request.input('terms')))
  }

  async write(ctx: HttpContext) {
    const { params, auth, request, session } = ctx
    const asked = await findForCandidate(auth.user!.id, params.id)
    // Checked by hand: the default puts the whole answer into the session,
    // which is a cookie and too small for it.
    const [error, data] = await writtenAnswerValidator.tryValidate(request.all())
    if (error) {
      session.flash('error', `Write an answer of up to ${VIDEO_TEXT_MAX} characters.`)
      return this.#back(ctx, asked.id)
    }
    return this.#form(ctx, asked.id, () => writeAnswer(asked, data.question, data.body))
  }

  async start({ params, auth, request, response }: HttpContext) {
    const asked = await findForCandidate(auth.user!.id, params.id)
    const { question, size } = await request.validateUsing(videoUploadValidator)
    return this.#json(response, async () => {
      const upload = await startUpload(asked, question, size)
      return { id: upload.id, received: 0, partBytes: VIDEO_PART_BYTES }
    })
  }

  /** The body is the part itself. A connection that breaks leaves nothing of it. */
  async part({ params, auth, request, response }: HttpContext) {
    const asked = await findForCandidate(auth.user!.id, params.id)
    const at = Number(request.qs().at)
    if (!Number.isInteger(at) || at < 0) {
      return response.status(422).send({ error: 'Say where this part starts.' })
    }
    const bytes = await readBody(request, VIDEO_PART_BYTES)
    if (bytes === 'too large') {
      return response.status(413).send({ error: 'This part of the recording is too large.' })
    }
    if (bytes === 'broken') return response.status(400).send({ error: null })
    return this.#json(response, async () => {
      const { stored, received } = await addPart(asked, Number(params.answerId), at, bytes)
      if (!stored) response.status(409)
      return { received }
    })
  }

  async finish({ params, auth, response }: HttpContext) {
    const asked = await findForCandidate(auth.user!.id, params.id)
    return this.#json(response, async () => {
      await finishUpload(asked, Number(params.answerId))
      return { ok: true }
    })
  }

  async destroy(ctx: HttpContext) {
    const { params, auth, response, session } = ctx
    const asked = await findForCandidate(auth.user!.id, params.id)
    if (!(await deleteAnswer(asked, Number(params.answerId)))) return response.notFound()
    if (asked.sentAt) session.flash('success', 'The recording is deleted, also for the company.')
    return this.#back(ctx, asked.id)
  }

  async send(ctx: HttpContext) {
    const { params, auth, session } = ctx
    const asked = await findForCandidate(auth.user!.id, params.id)
    return this.#form(ctx, asked.id, async () => {
      if (await sendAnswers(asked)) session.flash('success', 'Your answers are sent.')
    })
  }

  async #form(ctx: HttpContext, id: number, action: () => Promise<void>) {
    try {
      await action()
    } catch (error) {
      if (!(error instanceof VideoRefused)) throw error
      ctx.session.flash('error', error.message)
    }
    return this.#back(ctx, id)
  }

  #back({ response }: HttpContext, id: number) {
    return response.redirect().toPath(`/video-answers/${id}`)
  }

  async #json(response: HttpContext['response'], action: () => Promise<object>) {
    try {
      return await action()
    } catch (error) {
      if (!(error instanceof VideoRefused)) throw error
      return response.status(422).send({ error: error.message })
    }
  }
}

/** Reads a body no parser has touched, and never more than `most` bytes of it. */
async function readBody(request: HttpContext['request'], most: number) {
  if (Number(request.header('content-length')) > most) return 'too large'
  const chunks: Buffer[] = []
  let length = 0
  try {
    for await (const chunk of request.request) {
      length += chunk.length
      if (length > most) return 'too large'
      chunks.push(chunk)
    }
  } catch {
    return 'broken'
  }
  return Buffer.concat(chunks)
}
