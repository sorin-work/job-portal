import type { HttpContext } from '@adonisjs/core/http'
import type { CaseFileKind } from '#services/case_files'
import { fileToOpen } from '#services/case_service'
import { mediaSize, readMedia } from '#services/media_storage'

/**
 * The documents of cases and the files that were handed in. Needs a valid
 * signature and somebody who may see the file right now; everything else is a
 * 404, so the route does not tell which files exist. Always a download: a PDF
 * by a stranger is not opened on a page of this site.
 */
export default class CaseFilesController {
  async show({ request, params, response, auth }: HttpContext) {
    if (!auth.user || !request.hasValidSignature()) return response.notFound()
    const file = await fileToOpen(params.kind as CaseFileKind, Number(params.id), auth.user)
    const size = file && (await mediaSize(file.key))
    if (!file || size === null) return response.notFound()

    response.header('content-type', 'application/pdf')
    response.header(
      'content-disposition',
      `attachment; filename="${asciiName(file.name)}"; filename*=UTF-8''${encodeURIComponent(file.name)}`
    )
    response.header('content-length', size)
    response.header('cache-control', 'private, no-store')
    response.header('x-content-type-options', 'nosniff')
    return response.stream(readMedia(file.key))
  }
}

/** A header holds no other letters; browsers read the second name anyway. */
const asciiName = (name: string) => name.replace(/[^\x20-\x7e]/g, '_')
