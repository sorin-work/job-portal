import router from '@adonisjs/core/services/router'

/** Another kind of recording needs a word here and a line in the controller. */
export const MEDIA_KINDS = ['recording', 'video'] as const
export type MediaKind = (typeof MEDIA_KINDS)[number]

/**
 * A link to play a recording. It works for an hour and not for ten minutes
 * like the one of a CV: a player goes on asking for parts of the file while
 * somebody listens. The route still checks who is asking.
 */
export function mediaUrl(kind: MediaKind, id: number) {
  return router.builder().params({ kind, id }).makeSigned('media.show', { expiresIn: '1h' })
}
