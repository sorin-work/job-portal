import type { HttpContext } from '@adonisjs/core/http'
import hash from '@adonisjs/core/services/hash'
import router from '@adonisjs/core/services/router'
import { parseByteRange } from '#domain/byte_range'
import { archiveName, nextExportAt } from '#domain/data_export'
import { audit } from '#services/audit'
import { STORED_FILES, isStoredFile, readStored, sizeOfStored } from '#services/data_export/files'
import { ExportRefused, askForExport, exportOf, readyExport } from '#services/data_export/service'
import { passwordAgainValidator } from '#validators/data_export'

/**
 * Everything about a candidate in one archive. Asking for it and getting it
 * both take the password, so a stolen session gets nothing.
 */
export default class DataExportController {
  async show({ inertia, auth, response }: HttpContext) {
    const user = auth.getUserOrFail()
    // Theirs is explained there.
    if (!user.isCandidate) return response.redirect('/account')
    const found = await exportOf(user.id)
    const last = found && { state: found.state, askedAt: found.row.askedAt.toJSDate() }
    return inertia.render('account/export', {
      state: found?.state ?? 'none',
      askedAt: found?.row.askedAt.toISO() ?? null,
      size: found?.state === 'ready' ? found.row.size : null,
      until: found?.state === 'ready' ? found.row.expiresAt!.toISO() : null,
      nextAt: (last && nextExportAt(last)?.toISOString()) ?? null,
    })
  }

  async store(ctx: HttpContext) {
    const { auth, response, session } = ctx
    const user = auth.getUserOrFail()
    if (!(await this.knowsPassword(ctx))) return response.redirect().back()
    try {
      const row = await askForExport(user)
      await audit(ctx, 'account.export_ask', { subject: { type: 'data_export', id: row.id } })
    } catch (error) {
      if (!(error instanceof ExportRefused)) throw error
      session.flash('error', error.message)
    }
    return response.redirect('/account/export')
  }

  /** Leads to the file by a link for minutes, so that a download that breaks off can go on. */
  async download(ctx: HttpContext) {
    const { request, auth, inertia, response, session } = ctx
    const user = auth.getUserOrFail()
    if (!(await this.knowsPassword(ctx))) return response.redirect().back()
    const row = await readyExport(user.id)
    if (!row) {
      session.flash('error', 'This file is deleted. You can ask for your data again.')
      return response.redirect('/account/export')
    }
    await audit(ctx, 'account.export_download', { subject: { type: 'data_export', id: row.id } })
    const url = router
      .builder()
      .qs({ export: row.id })
      .makeSigned('data_export.archive', { expiresIn: '10m' })
    return request.header('x-inertia') ? inertia.location(url) : response.redirect(url)
  }

  /** Like a CV: the signature, and whoever it was made for. Anything else is a 404. */
  async archive({ request, auth, response }: HttpContext) {
    if (!request.hasValidSignature()) return response.notFound()
    const row = await readyExport(auth.getUserOrFail().id)
    if (!row || row.id !== Number(request.qs().export)) return response.notFound()
    const size = await sizeOfStored(row.fileKey!)
    if (size === null) return response.notFound()

    response.header('content-type', 'application/zip')
    response.header(
      'content-disposition',
      `attachment; filename="${archiveName(row.readyAt!.toJSDate())}"`
    )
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
    return response.stream(readStored(row.fileKey!, part ?? undefined))
  }

  /**
   * Where the archive leads for a file that was too large for it. The link
   * behind this checks whose file it is.
   */
  async file({ params, auth, response }: HttpContext) {
    if (!isStoredFile(params.kind)) return response.notFound()
    const id = params.kind === 'profile_cv' ? auth.getUserOrFail().id : Number(params.id)
    return response.redirect().toPath(STORED_FILES[params.kind].url(id))
  }

  private async knowsPassword({ request, auth, session }: HttpContext) {
    const { password } = await request.validateUsing(passwordAgainValidator)
    if (await hash.verify(auth.getUserOrFail().password, password)) return true
    session.flashErrors({ password: 'That is not your password.' })
    return false
  }
}
