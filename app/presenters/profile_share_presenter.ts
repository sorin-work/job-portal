import type ProfileShare from '#models/profile_share'
import { calendarDate } from '#domain/availability'
import { shareUrl } from '#services/profile_sharing'

/** A link on the list of its owner. Nobody else sees any of this. */
export function serializeShare(share: ProfileShare, today = calendarDate()) {
  const endsOn = share.endsOn.toISODate()!
  const endedOn = share.endedAt?.toUTC().toISODate() ?? null
  return {
    id: share.id,
    name: share.name,
    shows: share.shows,
    line: share.line,
    endsOn,
    visits: share.visits,
    url: shareUrl(share),
    /** Over: on which day, or that it ran out by itself. */
    ended: endedOn && endedOn <= endsOn ? endedOn : endsOn < today ? ('ran_out' as const) : null,
  }
}

export type OwnShare = ReturnType<typeof serializeShare>
