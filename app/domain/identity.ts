/**
 * Identity checks: the states they go through, why one can fail, and the
 * comparison of the name on the document with the name on the profile. The
 * provider keeps the document; all we ever hold is what is listed here.
 */

export const IDENTITY_STATUSES = [
  'pending',
  'processing',
  'verified',
  'failed',
  'expired',
  'cancelled',
] as const

export type IdentityStatus = (typeof IDENTITY_STATUSES)[number]

/**
 * A check the candidate can still finish. There is at most one per person.
 */
export const OPEN_IDENTITY_STATUSES: readonly IdentityStatus[] = ['pending', 'processing', 'failed']

/**
 * Why a check failed, in our own words, so every provider's codes end up in
 * the same short list. Only the candidate sees these. Being too young and
 * living in a country the provider does not cover share one code on
 * purpose: the first would say something about the person's age.
 */
export const IDENTITY_REASONS = {
  document_expired: 'The document has expired. Use one that is still valid.',
  document_unreadable:
    'The document could not be read. Take the photo in good light, with the whole document in the picture.',
  document_not_supported:
    'This kind of document is not accepted. Try a passport, an identity card or a driving licence.',
  face_mismatch:
    'The photo of your face did not match the document. Try again in good light, without sunglasses or a hat.',
  face_unreadable:
    'The photo of your face could not be checked. Try again in good light, looking straight at the camera.',
  declined: 'You did not agree to the check. That is fine: it is never required to apply.',
  not_eligible: 'The provider cannot check you. That says nothing about you as an applicant.',
  other: 'The provider could not complete the check. You can try again.',
} as const

export type IdentityReason = keyof typeof IDENTITY_REASONS

/**
 * How the name on the document compared with the profile name.
 *
 * - `matches`, `differs`: the outcome of the comparison
 * - `outdated`: the profile name changed afterwards, so the outcome says
 *   nothing any more
 * - `unknown`: the provider confirmed the document but gave no name
 *
 * Null in the database means the comparison has not happened yet.
 */
export type NameMatch = 'matches' | 'differs' | 'outdated' | 'unknown'

/**
 * What to do when something says a check is now in state `incoming`.
 *
 * Providers send events more than once and in any order, so an event is a
 * hint while the provider's own answer (`provider`) is the truth. A
 * verified check stays verified whatever arrives late. `ask` means the
 * order cannot be told from the event alone: "processing" after "failed" is
 * either a late event or a second attempt.
 */
export function nextIdentityStatus(
  current: IdentityStatus,
  incoming: IdentityStatus,
  source: 'event' | 'provider'
): IdentityStatus | 'ask' {
  if (current === 'verified' || current === incoming) return current
  if (incoming === 'verified') return 'verified'
  if (current === 'cancelled' || current === 'expired') return current
  // Nothing goes back to "not started"; starting again is the candidate's
  // own click and does not come through here.
  if (incoming === 'pending') return current
  if (current === 'failed' && incoming === 'processing' && source === 'event') return 'ask'
  return incoming
}

export type DocumentName = { first: string | null; last: string | null }

// Letters that Unicode does not take apart into a base letter and an accent.
const LETTERS: Record<string, string> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  đ: 'd',
  ð: 'd',
  ł: 'l',
  ı: 'i',
  þ: 'th',
}

/**
 * A name as a list of plain lower case words. Hyphens separate words,
 * apostrophes and dots disappear ("O'Neill" is one word).
 *
 * The machine-readable line of a passport writes "Müller" as MUELLER and
 * "Søren" as SOEREN, so both spellings are folded into one. That also folds
 * the "ue" of "Samuel", which does no harm because it happens on both sides.
 */
export function nameWords(name: string): string[] {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[ßæœøđðłıþ]/g, (letter) => LETTERS[letter])
    .replace(/['’‘`´ʼ.]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((word) => word.replace(/ae|aa/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u'))
}

/**
 * Whether two spellings are the same name to the comparison below, so that
 * going from "ana pop" to "Ana Pop" does not cost anybody their badge.
 */
export function sameName(a: string, b: string) {
  return nameWords(a).sort().join(' ') === nameWords(b).sort().join(' ')
}

/**
 * Compares the name on a document with the name on a profile.
 *
 * People leave out middle names, use one of two family names, or write the
 * family name first, so the order does not matter and one side may have
 * words the other lacks, but not both. At least one given name and one
 * family name have to be on both sides: sharing a first name is not enough.
 */
export function compareNames(document: DocumentName, profileName: string): NameMatch {
  const given = nameWords(document.first ?? '')
  const family = nameWords(document.last ?? '')
  const onDocument = [...given, ...family]
  if (onDocument.length === 0) return 'unknown'

  const onProfile = nameWords(profileName)
  // "De La Cruz" and "Delacruz", "Jean-Pierre" and "Jeanpierre".
  const joined = onProfile.join('')
  if (joined === onDocument.join('') || joined === [...family, ...given].join('')) return 'matches'

  const shares = (words: string[]) =>
    words.length === 0 || words.some((word) => onProfile.includes(word))
  if (!shares(given) || !shares(family)) return 'differs'

  // A single letter stands for any word that starts with it ("Ana M. Pop").
  const covered = (words: string[], by: string[]) =>
    words.every((word) =>
      by.some((other) => other === word || (word.length === 1 && other.startsWith(word)))
    )
  return covered(onProfile, onDocument) || covered(onDocument, onProfile) ? 'matches' : 'differs'
}

/**
 * What an employer gets to see of a check. Failed and unfinished checks are
 * not part of it on purpose.
 */
export type IdentityBadge = { verifiedAt: string; name: 'matches' | 'differs' }

export function badgeMonth(badge: IdentityBadge) {
  return new Date(badge.verifiedAt).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
