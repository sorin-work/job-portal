import { createReadStream } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import { storageRoot } from '#services/cv_storage'
import { cvUrl } from '#services/cv_links'
import { mediaUrl } from '#services/media_links'

/**
 * The kinds of stored files that go into an archive: the folder and the name
 * they get there, and the link by which this site hands out the same file, for
 * those too large. `id` is that of the row, or of the account where a row has
 * none. Another kind is one more line; the address behind its link has to check
 * whose file it is, as those of all of these do.
 */
export const STORED_FILES = {
  profile_cv: { folder: 'cv', name: 'profile', url: (id) => cvUrl('profile', id) },
  application_cv: { folder: 'cv', name: 'application', url: (id) => cvUrl('application', id) },
  shared_cv: { folder: 'cv', name: 'request', url: (id) => cvUrl('contact', id) },
  recording: {
    folder: 'recordings',
    name: 'recording',
    url: (id) => mediaUrl('recording', id),
  },
  video: { folder: 'videos', name: 'video', url: (id) => mediaUrl('video', id) },
} satisfies Record<string, { folder: string; name: string; url: (id: number) => string }>

export type StoredFile = keyof typeof STORED_FILES
export const isStoredFile = (kind: string): kind is StoredFile => Object.hasOwn(STORED_FILES, kind)

/** Folders under STORAGE_PATH and names the app makes up. */
const KEY = /^[a-z_]+\/[0-9a-f-]{36}\.[a-z0-9]{1,5}$/

function absolute(key: string) {
  if (!KEY.test(key)) throw new Error(`Refusing an unexpected storage key: ${key}`)
  return join(storageRoot(), key)
}

/** Opens a stored file, or null when it is gone. Whoever opens it closes it. */
export async function openStored(key: string) {
  let handle: FileHandle
  try {
    handle = await open(absolute(key), 'r')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
  const { size } = await handle.stat()
  return { handle, size }
}

export function readStored(key: string, part?: { start: number; end: number }) {
  return createReadStream(absolute(key), part)
}

export async function sizeOfStored(key: string): Promise<number | null> {
  const found = await openStored(key)
  await found?.handle.close()
  return found?.size ?? null
}
