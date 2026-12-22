import type { HttpContext } from '@adonisjs/core/http'
import type User from '#models/user'
import { parseByteRange } from '#domain/byte_range'
import { mediaSize, readMedia } from '#services/media_storage'
import type { MediaKind } from '#services/media_links'
import { recordingToPlay } from '#services/recording_service'
import { videoToPlay } from '#services/video_answer_service'

/** Says which file somebody may play, or null. Never why not. */
type Resolve = (id: number, user: User) => Promise<{ key: string; contentType: string } | null>

const RESOLVERS: Record<MediaKind, Resolve> = {
  recording: recordingToPlay,
  video: videoToPlay,
}

/**
 * Plays recordings. Needs a valid signature and a signed-in user who may
 * hear the file; everything else is a 404, so the route does not tell which
 * recordings exist.
 */
export default class MediaController {
  async show({ request, params, response, auth }: HttpContext) {
    if (!auth.user || !request.hasValidSignature()) return response.notFound()
    const file = await RESOLVERS[params.kind as MediaKind](Number(params.id), auth.user)
    const size = file && (await mediaSize(file.key))
    if (!file || size === null) return response.notFound()

    response.header('content-type', file.contentType)
    response.header('content-disposition', 'inline')
    response.header('cache-control', 'private, no-store')
    response.header('x-content-type-options', 'nosniff')
    response.header('accept-ranges', 'bytes')

    const part = parseByteRange(request.header('range'), size)
    if (part === 'bad') {
      response.header('content-range', `bytes */${size}`)
      return response.status(416).send('')
    }
    if (part) {
      response.status(206)
      response.header('content-range', `bytes ${part.start}-${part.end}/${size}`)
    }
    response.header('content-length', part ? part.end - part.start + 1 : size)
    return response.stream(readMedia(file.key, part ?? undefined))
  }
}
