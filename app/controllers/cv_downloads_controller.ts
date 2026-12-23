import type { HttpContext } from '@adonisjs/core/http'
import CandidateProfile from '#models/candidate_profile'
import Application from '#models/application'
import ContactRequest from '#models/contact_request'
import type User from '#models/user'
import { mayOpenAdvert, mayOpenApplication } from '#services/company_people'
import { cvExists, readCv } from '#services/cv_storage'

/**
 * Serves CV files. Needs both a valid, unexpired signature and a signed-in
 * user who may see the file right now, whatever they could see when the link
 * was made. Answers 404 in every refused case, so the
 * route does not tell which files exist.
 */
export default class CvDownloadsController {
  async show({ request, params, response, auth }: HttpContext) {
    const user = auth.user
    if (!user || !request.hasValidSignature()) return response.notFound()

    const file = await this.resolve(params.kind, Number(params.id), user)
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

  private async resolve(kind: string, id: number, user: User) {
    if (kind === 'profile') {
      if (id !== user.id) return null
      const profile = await CandidateProfile.find(id)
      return profile?.cvPath ? { key: profile.cvPath, name: profile.cvName ?? 'cv.pdf' } : null
    }
    if (kind === 'application') {
      const application = await Application.find(id)
      if (!application?.cvPath) return null
      const isCandidate = application.candidateId === user.id
      if (!isCandidate && !(await mayOpenApplication(user, 'applicants.view', id))) return null
      return { key: application.cvPath, name: application.cvName ?? 'cv.pdf' }
    }
    if (kind === 'contact') {
      const request = await ContactRequest.find(id)
      if (!request?.sharedCvPath) return null
      const isCandidate = request.candidateId === user.id
      const about = { id: request.jobId, companyId: request.companyId }
      if (!isCandidate && !(await mayOpenAdvert(user, 'pool.use', about))) return null
      return { key: request.sharedCvPath, name: request.sharedCvName ?? 'cv.pdf' }
    }
    return null
  }
}
