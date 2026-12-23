import type { HttpContext } from '@adonisjs/core/http'
import type { LucidModel, LucidRow, ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import { PAGE_SIZE, toCursor } from '#domain/public_api'
import { ApiError } from '#services/public_api/errors'

/**
 * A typing mistake in a filter must not look like an answer: without this,
 * `?stag=new` would quietly return everything.
 */
export function refuseUnknown({ request }: HttpContext, known: string[]) {
  for (const name of Object.keys(request.qs())) {
    if (!known.includes(name)) {
      throw new ApiError('invalid_request', `There is no parameter "${name}" here.`, name)
    }
  }
}

export type Paging = { limit?: number; cursor?: unknown; updated_since?: unknown }

/**
 * One page, the newest record first. It goes on behind an id and not at a
 * number of rows, so nothing is skipped or repeated when records arrive
 * between two pages.
 */
export async function page<Row extends LucidRow & { id: number }, Shown>(
  query: ModelQueryBuilderContract<LucidModel, Row>,
  { limit = PAGE_SIZE.default, cursor, updated_since: since }: Paging,
  show: (row: Row) => Shown
) {
  // The rules have made a number and a date of the text.
  if (cursor) query.where('id', '<', cursor as unknown as number)
  if (since) query.whereRaw('coalesce(updated_at, created_at) >= ?', [since as unknown as Date])
  const rows = await query.orderBy('id', 'desc').limit(limit + 1)
  const shown = rows.slice(0, limit)
  return {
    data: shown.map(show),
    next_cursor: rows.length > limit ? toCursor(shown.at(-1)!.id) : null,
  }
}
