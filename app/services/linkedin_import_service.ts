import { isEmpty, type CvSuggestions } from '#domain/cv_import'
import { LINKEDIN_FILES, readLinkedInExport, type LinkedInFile } from '#domain/linkedin_export'
import { storeSuggestions } from '#services/cv_import_service'
import { readFromZip, ZipRefused, type ZipReason } from '#services/zip_reader'

/**
 * Suggestions from the archive that a member downloads at LinkedIn. It is read
 * in memory while the request lasts and never written anywhere. Four files of
 * it are unpacked; messages, connections and everything else about other
 * people stay packed.
 */

export const LINKEDIN_PAGE = '/profile/linkedin'
export const LINKEDIN_MAX_BYTES = 15 * 1024 * 1024

export class LinkedInUnreadable extends Error {}

const MESSAGES: Record<ZipReason, string> = {
  broken:
    'This is not a ZIP file, or it is damaged. Upload the file as you downloaded it from LinkedIn.',
  encrypted: 'This ZIP file has a password. Upload the file as you downloaded it from LinkedIn.',
  unsupported:
    'This ZIP file is of a kind that is not read here. Upload the file as you downloaded it from LinkedIn.',
  too_big:
    'This file holds far more than a profile. At LinkedIn, tick only Profile, Positions, Education and Skills.',
  duplicate:
    'One of the files is in this ZIP file twice, and we cannot tell which one counts. Upload the file as you downloaded it from LinkedIn.',
}

export async function importFromLinkedIn(userId: number, zip: Buffer) {
  const suggestions = await readArchive(zip)
  if (isEmpty(suggestions)) {
    throw new LinkedInUnreadable(
      ['Nothing was found that fits a profile.', ...(suggestions.remarks ?? [])].join(' ')
    )
  }
  await storeSuggestions(userId, 'linkedin', suggestions)
}

export async function readArchive(zip: Buffer): Promise<CvSuggestions> {
  let packed: Map<LinkedInFile, Buffer>
  try {
    packed = await readFromZip(zip, LINKEDIN_FILES)
  } catch (error) {
    if (error instanceof ZipRefused) throw new LinkedInUnreadable(MESSAGES[error.reason])
    throw error
  }
  if (!packed.size) {
    throw new LinkedInUnreadable(
      `None of ${LINKEDIN_FILES.join(', ')} is in this file. At LinkedIn, tick Profile, Positions, Education and Skills when you ask for your data.`
    )
  }

  const files: Partial<Record<LinkedInFile, string | null>> = {}
  for (const [name, data] of packed) files[name] = asUtf8(data)
  return readLinkedInExport(files, new Date())
}

/** Null for another encoding. It could be guessed, and be wrong in every name. */
function asUtf8(data: Buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return null
  }
}
