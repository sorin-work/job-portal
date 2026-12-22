import type { HttpContext } from '@adonisjs/core/http'
import CandidateProfile from '#models/candidate_profile'
import Application from '#models/application'
import ContactRequest from '#models/contact_request'
import CompanyMember from '#models/company_member'
import { cvExists, readCv } from '#services/cv_storage'

/**
 * Serves CV files. Needs both a valid, unexpired signature and a signed-in
 * user who may see the file. Answers 404 in every refused case, so the
 * route does not tell which files exist.
 */
export default class CvDownloadsController {
  async show({ request, params, response, auth }: HttpContext) {
    const user = auth.user
    if (!user || !request.hasValidSignature()) return response.notFound()

    const file = await this.resolve(params.kind, Number(params.id), user.id)
    if (!file || !(await cvExists(file.key))) return response.notFound()

    response.header('content-type', 'application/pdf')
    response.header(
      'content-disposition',
      `attachment; filename="${file.name}"; filename*=UTF-8''${encodeURIComponent(file.name)}`
    )
    response.header('cache-control', 'private, no-store')
    response.header('x-content-type-options', 'nosniff')
    return response.stream(readCv(file.key))
  }

  private async resolve(kind: string, id: number, userId: number) {
    if (kind === 'profile') {
      if (id !== userId) return null
      const profile = await CandidateProfile.find(id)
      return profile?.cvPath ? { key: profile.cvPath, name: profile.cvName ?? 'cv.pdf' } : null
    }
    if (kind === 'application') {
      const application = await Application.query().where('id', id).preload('job').first()
      if (!application?.cvPath) return null
      const isCandidate = application.candidateId === userId
      if (!isCandidate && !(await isMember(userId, application.job.companyId))) return null
      return { key: application.cvPath, name: application.cvName ?? 'cv.pdf' }
    }
    if (kind === 'contact') {
      const request = await ContactRequest.find(id)
      if (!request?.sharedCvPath) return null
      const isCandidate = request.candidateId === userId
      if (!isCandidate && !(await isMember(userId, request.companyId))) return null
      return { key: request.sharedCvPath, name: request.sharedCvName ?? 'cv.pdf' }
    }
    return null
  }
}

async function isMember(userId: number, companyId: number) {
  return !!(await CompanyMember.query()
    .where('user_id', userId)
    .where('company_id', companyId)
    .first())
}
