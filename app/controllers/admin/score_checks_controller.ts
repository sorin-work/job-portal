import type { HttpContext } from '@adonisjs/core/http'
import ScoreCheck from '#models/score_check'
import { agreement } from '#domain/score_agreement'
import { parsePage } from '#domain/paging'
import { serializeCheck } from '#presenters/score_check_presenter'
import { checkOfWhatIsInUse, suggestionsWithCorrections } from '#services/score_check_service'

export default class AdminScoreChecksController {
  async index({ inertia, request }: HttpContext) {
    const checks = await ScoreCheck.query()
      .preload('results')
      .orderBy('id', 'desc')
      .paginate(parsePage(request.input('page')), 10)

    return inertia.render('admin/score_checks', {
      inUse: await checkOfWhatIsInUse(),
      checks: checks.all().map(serializeCheck),
      agreement: agreement(await suggestionsWithCorrections()),
      meta: { currentPage: checks.currentPage, lastPage: checks.lastPage },
    })
  }
}
