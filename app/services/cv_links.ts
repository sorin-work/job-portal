import router from '@adonisjs/core/services/router'

export type CvKind = 'profile' | 'application' | 'contact'

/**
 * A download link that works for ten minutes. The download route still
 * checks who is asking; the signature only stops old links (from browser
 * history, a forwarded email, a log file) from working later.
 */
export function cvUrl(kind: CvKind, id: number) {
  return router.builder().params({ kind, id }).makeSigned('cv.download', { expiresIn: '10m' })
}
