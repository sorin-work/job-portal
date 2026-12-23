import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import { page, refuseUnknown } from '#controllers/api/listing'
import { parseId } from '#domain/public_api'
import { jobDetail, jobSummary } from '#presenters/public_api_presenter'
import { ApiError } from '#services/public_api/errors'
import { jobListFields, jobListValidator } from '#validators/public_api'

export default class ApiJobsController {
  async index(ctx: HttpContext) {
    refuseUnknown(ctx, Object.keys(jobListFields.getProperties()))
    const { state, ...paging } = await jobListValidator.validate(ctx.request.qs())
    const query = Job.query().where('company_id', ctx.company.id).preload('company').preload('tags')
    if (state) query.where('status', state)
    return page(query, paging, jobSummary)
  }

  async show(ctx: HttpContext) {
    refuseUnknown(ctx, [])
    const job = await Job.query()
      .where('company_id', ctx.company.id)
      .where('id', parseId(ctx.params.id) ?? 0)
      .preload('company')
      .preload('tags')
      .preload('questions')
      .first()
    if (!job) throw new ApiError('not_found', 'There is no such advert.')
    return { data: jobDetail(job) }
  }
}
