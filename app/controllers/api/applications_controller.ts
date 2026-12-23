import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import router from '@adonisjs/core/services/router'
import ApiToken from '#models/api_token'
import Application from '#models/application'
import { page, refuseUnknown } from '#controllers/api/listing'
import { parseId } from '#domain/public_api'
import { assertUsable } from '#middleware/api_token_middleware'
import {
  applicationDetail,
  applicationSummary,
  personalDataOf,
} from '#presenters/public_api_presenter'
import { cvExists, readCv } from '#services/cv_storage'
import { appUrl } from '#services/links'
import { ApiError, apiHeaders } from '#services/public_api/errors'
import { applicationListFields, applicationListValidator } from '#validators/public_api'

const CV_LINK_MINUTES = 5

export default class ApiApplicationsController {
  async index(ctx: HttpContext) {
    refuseUnknown(ctx, Object.keys(applicationListFields.getProperties()))
    const filters = await applicationListValidator.validate(ctx.request.qs())
    const { job_id: jobId, stage, ...paging } = filters
    const query = applicationsOf(ctx.company.id)
    // A number by now, whatever the type says.
    if (jobId) query.where('job_id', jobId as unknown as number)
    if (stage) query.where('status', stage)
    return page(query, paging, applicationSummary)
  }

  async show(ctx: HttpContext) {
    refuseUnknown(ctx, [])
    const application = await find(ctx.company.id, ctx.params.id)
    await application.load('answers', (query) => query.preload('question'))
    return { data: applicationDetail(application) }
  }

  /** Where the CV is, for five minutes. */
  async cv(ctx: HttpContext) {
    refuseUnknown(ctx, [])
    const application = await find(ctx.company.id, ctx.params.id)
    await cvOf(application)
    const expiresAt = DateTime.now().plus({ minutes: CV_LINK_MINUTES })
    return {
      data: {
        file_name: application.cvName ?? 'cv.pdf',
        content_type: 'application/pdf',
        url: router
          .builder()
          .prefixUrl(appUrl())
          .params({ id: application.id })
          .qs({ by: ctx.apiToken.id })
          .makeSigned('api.cv_file', { expiresIn: `${CV_LINK_MINUTES} minutes` }),
        expires_at: expiresAt.toUTC().toISO(),
      },
    }
  }

  /**
   * The file behind that link. The link is enough, so that it can be handed to
   * a program that has no token; but it only works as long as the token that
   * asked for it does.
   */
  async file(ctx: HttpContext) {
    const { request, response, params } = ctx
    apiHeaders(ctx)
    if (!request.hasValidSignature()) {
      throw new ApiError(
        'not_found',
        'This link has run out or is not complete. Ask for a new one.'
      )
    }
    const token = await ApiToken.query()
      .where('id', parseId(request.input('by')) ?? 0)
      .preload('company')
      .firstOrFail()
    await assertUsable(token, 'cvs:read')
    const application = await find(token.companyId, params.id)
    const key = await cvOf(application)

    const name = application.cvName ?? 'cv.pdf'
    // Headers hold no letters outside of Latin; the second form has them all.
    const plain = name.replace(/[^\x20-\x7e]|["\\%]/g, '_')
    response.header('content-type', 'application/pdf')
    response.header(
      'content-disposition',
      `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name)}`
    )
    return response.stream(readCv(key))
  }
}

function applicationsOf(companyId: number) {
  return Application.query().whereHas('job', (job) => job.where('company_id', companyId))
}

/** Another company's is not refused but not found. */
async function find(companyId: number, id: unknown) {
  const application = await applicationsOf(companyId)
    .where('id', parseId(id) ?? 0)
    .first()
  if (!application) throw new ApiError('not_found', 'There is no such application.')
  return application
}

/** The storage key of a CV that may be fetched and is there. */
async function cvOf(application: Application): Promise<string> {
  const personalData = personalDataOf(application)
  if (personalData === 'erased') {
    throw new ApiError(
      'application_erased',
      'The candidate deleted their account. Delete your copy as well.'
    )
  }
  if (personalData === 'on_site_only') {
    throw new ApiError(
      'not_found',
      'This application is from before candidates were told about the API. Its CV can only be opened on the site.'
    )
  }
  if (!application.cvPath || !(await cvExists(application.cvPath))) {
    throw new ApiError('not_found', 'This application has no CV.')
  }
  return application.cvPath
}
