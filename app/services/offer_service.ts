import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Offer from '#models/offer'

/**
 * The offer the candidate of this application accepted and that still holds,
 * or null. There is at most one; an index sees to it.
 */
export function acceptedOfferOf(
  applicationId: number,
  trx?: TransactionClientContract
): Promise<Offer | null> {
  return Offer.query(trx ? { client: trx } : undefined)
    .where('application_id', applicationId)
    .where('status', 'accepted')
    .first()
}
