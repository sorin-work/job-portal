import type { HttpContext } from '@adonisjs/core/http'
import Project from '#models/project'
import { refuseUnknown } from '#controllers/api/listing'
import { parseId } from '#domain/public_api'
import { ApiError, type ApiErrorCode } from '#services/public_api/errors'
import { WorkRefused, receivePieces, type NewPiece } from '#services/work_check_service'
import { PIECE_FIELDS, requestPiecesValidator } from '#validators/work_checks'

const CODES: Record<WorkRefused['code'], ApiErrorCode> = {
  not_set_up: 'checking_not_set_up',
  over: 'project_over',
  differs: 'piece_differs',
  too_many: 'daily_limit',
  wrong: 'invalid_request',
}

/** The one thing that programs write: work of a project, to be looked at. */
export default class ApiWorkController {
  /**
   * All pieces of a request or none, so that a program never has to find out
   * how far it got. Whether a piece was drawn is not in the answer: whoever did
   * the work may run the program, and should not know.
   */
  async store(ctx: HttpContext) {
    const { params, request, response, company } = ctx
    refuseUnknown(ctx, [])
    const project = await Project.query()
      .where('company_id', company.id)
      .where('id', parseId(params.id) ?? 0)
      .first()
    if (!project) throw new ApiError('not_found', 'There is no such project.')

    if (!request.is(['application/json'])) {
      throw new ApiError(
        'invalid_request',
        'Send the pieces as JSON, with the header "Content-Type: application/json".'
      )
    }
    const body = request.body()
    refuseUnknownFields(body)
    const { pieces } = await requestPiecesValidator.validate(body)
    try {
      const received = await receivePieces(project.id, 'api', pieces.map(toPiece))
      return { data: { pieces: received } }
    } catch (error) {
      if (!(error instanceof WorkRefused)) throw error
      if (error.code === 'too_many') response.header('retry-after', '3600')
      const message = error.message.endsWith('.') ? error.message : `${error.message}.`
      throw new ApiError(CODES[error.code], message, error.field ?? undefined)
    }
  }
}

type Checked = {
  id: string
  place_id?: number
  application_id?: number
  title: string
  text?: string
  url?: string
}

function toPiece(piece: Checked, index: number): NewPiece {
  const at = `pieces.${index}`
  if (Boolean(piece.place_id) === Boolean(piece.application_id)) {
    throw new ApiError(
      'invalid_request',
      'Say whose work it is, with a place_id or an application_id and not both.',
      `${at}.place_id`
    )
  }
  if (!piece.text && !piece.url) {
    throw new ApiError('invalid_request', 'A piece needs a text or a url, or both.', `${at}.text`)
  }
  return {
    id: piece.id,
    placeId: piece.place_id,
    applicationId: piece.application_id,
    title: piece.title,
    text: piece.text ?? null,
    url: piece.url ?? null,
  }
}

/** As in an address: a misspelled field must not look as if it had arrived. */
function refuseUnknownFields(body: Record<string, unknown>) {
  const check = (record: unknown, known: string[], at: string) => {
    if (typeof record !== 'object' || record === null) return
    const name = Object.keys(record).find((key) => !known.includes(key))
    if (name !== undefined) {
      throw new ApiError(
        'invalid_request',
        `There is no field "${name.slice(0, 50)}" here.`,
        at + name.slice(0, 50)
      )
    }
  }
  check(body, ['pieces'], '')
  if (!Array.isArray(body.pieces)) return
  // The validator refuses more, and need not wait for all of them.
  for (const [index, piece] of body.pieces.slice(0, 100).entries()) {
    check(piece, PIECE_FIELDS, `pieces.${index}.`)
  }
}
