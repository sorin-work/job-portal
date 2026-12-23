import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import {
  VectorsRefused,
  deleteVectors,
  startVectors,
  stopVectors,
} from '#services/meaning/overview'

/** The vectors for matching by meaning; they are shown on the page of the models. */
export default class AdminVectorsController {
  async start(ctx: HttpContext) {
    const { session } = ctx
    try {
      const target = await startVectors()
      await audit(ctx, 'admin.vectors_start', { meta: { name: target.name, model: target.model } })
      session.flash('success', 'Started. It runs in the background; you can leave this page.')
    } catch (error) {
      if (!(error instanceof VectorsRefused)) throw error
      session.flash('error', error.message)
    }
    return ctx.response.redirect().toPath('/admin/llm')
  }

  async stop(ctx: HttpContext) {
    const { session } = ctx
    if (await stopVectors()) {
      await audit(ctx, 'admin.vectors_stop')
      session.flash('success', 'Stopped. What was computed so far is deleted.')
    } else session.flash('error', 'Nothing is being computed.')
    return ctx.response.redirect().toPath('/admin/llm')
  }

  async destroy(ctx: HttpContext) {
    const { session } = ctx
    if (await deleteVectors()) {
      await audit(ctx, 'admin.vectors_delete')
      session.flash('success', 'All vectors are deleted. Lists go by skills and words alone.')
    } else session.flash('error', 'There are no vectors.')
    return ctx.response.redirect().toPath('/admin/llm')
  }
}
