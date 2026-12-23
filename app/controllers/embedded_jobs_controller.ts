import type { HttpContext } from '@adonisjs/core/http'
import { LIST_SECONDS, MAX_LISTED, SCRIPT_SECONDS, parseTheme } from '#domain/embedded_jobs'
import { parseJobRef } from '#domain/job_ref'
import { framedJob, openJob } from '#presenters/embedded_jobs_presenter'
import { embedFile, noteFromSite, openJobsOf } from '#services/embedded_jobs'
import { allowFraming, embedHeaders } from '#services/framing'
import { absoluteUrl } from '#services/links'

/** A company's open adverts for its own site. Nobody is signed in here, see kernel.ts. */
export default class EmbeddedJobsController {
  /** The one page of this app that other sites may frame. */
  async show(ctx: HttpContext) {
    const { params, request, response, view } = ctx
    const list = await openJobsOf(params.company)
    if (!list) return this.#unknown(ctx)

    const css = await embedFile('list.css')
    const script = await embedFile('height.js')
    embedHeaders(ctx)
    allowFraming(ctx, [
      `default-src 'none'`,
      `style-src ${css.hash}`,
      `script-src ${script.hash}`,
      `base-uri 'none'`,
      `form-action 'none'`,
    ])
    response.header('cache-control', `public, max-age=${LIST_SECONDS}`)
    return view.render('embedded_jobs', {
      theme: parseTheme(request.qs().theme),
      jobs: list.jobs.map(framedJob),
      more:
        list.total > MAX_LISTED
          ? { total: list.total, url: absoluteUrl(`/companies/${list.company.slug}`) }
          : null,
      // With their tags, so that nothing comes between them and the text: the
      // policy allows exactly this text.
      style: `<style>${css.text}</style>`,
      script: `<script>${script.text}</script>`,
    })
  }

  async json(ctx: HttpContext) {
    const list = await openJobsOf(ctx.params.company)
    if (!list) return this.#unknown(ctx)
    embedHeaders(ctx)
    ctx.response.header('cache-control', `public, max-age=${LIST_SECONDS}`)
    return { jobs: list.jobs.map(openJob), total: list.total }
  }

  async script(ctx: HttpContext) {
    const { text } = await embedFile('jobs.js')
    embedHeaders(ctx)
    ctx.response.header('cache-control', `public, max-age=${SCRIPT_SECONDS}`)
    ctx.response.header('content-type', 'text/javascript; charset=utf-8')
    return text
  }

  /**
   * "Apply now" for somebody who came from the company's site. Notes that and
   * goes on to the form, which decides if there is anything to apply for.
   */
  async apply(ctx: HttpContext) {
    const { params, response } = ctx
    const ref = parseJobRef(params.ref)
    if (!ref) return response.notFound()
    noteFromSite(ctx, ref.id)
    response.header('cache-control', 'private, no-store')
    return response.redirect().toPath(`/jobs/${params.ref}/apply`)
  }

  #unknown(ctx: HttpContext) {
    embedHeaders(ctx)
    ctx.response.header('cache-control', 'no-store')
    ctx.response.header('content-type', 'text/plain; charset=utf-8')
    return ctx.response.notFound(
      'There is no such company here. Copy the code for your site again.'
    )
  }
}
