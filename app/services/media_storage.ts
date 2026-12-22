import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { MediaContainer } from '#domain/media_file'
import { storageRoot } from '#services/cv_storage'

/**
 * Recordings on disk, next to the CVs: under STORAGE_PATH, outside public/,
 * with names the app makes up. Nothing a user sends ends up in a path, and
 * files are only ever served through the signed route in media_links.ts.
 * Another kind of recording is one more folder here.
 */
export const MEDIA_FOLDERS = ['recordings'] as const
export type MediaFolder = (typeof MEDIA_FOLDERS)[number]

const KEY = new RegExp(`^(${MEDIA_FOLDERS.join('|')})/[0-9a-f-]{36}\\.(webm|ogg|mp4)$`)

function absolute(key: string) {
  if (!KEY.test(key)) throw new Error(`Refusing an unexpected storage key: ${key}`)
  return join(storageRoot(), key)
}

/** Copies a checked upload into storage and returns its key. */
export async function storeMedia(folder: MediaFolder, container: MediaContainer, from: string) {
  const key = `${folder}/${randomUUID()}.${container}`
  await mkdir(join(storageRoot(), folder), { recursive: true })
  await copyFile(from, absolute(key))
  return key
}

export async function deleteMedia(key: string) {
  await rm(absolute(key), { force: true })
}

/** The size in bytes, or null when there is no such file. */
export async function mediaSize(key: string): Promise<number | null> {
  try {
    const info = await stat(absolute(key))
    return info.isFile() ? info.size : null
  } catch {
    return null
  }
}

export function readMedia(key: string, part?: { start: number; end: number }) {
  return createReadStream(absolute(key), part)
}

/**
 * Files that nothing points to: the app stopped between writing a file and
 * its row, or a deletion did not reach the disk. Young files are left alone,
 * because their row may be on its way.
 */
export async function deleteUnknownMedia(
  folder: MediaFolder,
  olderThan: Date,
  knownKeys: (keys: string[]) => Promise<string[]>
): Promise<number> {
  const names = await readdir(join(storageRoot(), folder)).catch(() => [] as string[])
  const old: string[] = []
  for (const name of names) {
    const key = `${folder}/${name}`
    if (!KEY.test(key)) continue
    const info = await stat(absolute(key)).catch(() => null)
    if (info && info.mtime < olderThan) old.push(key)
  }
  if (old.length === 0) return 0
  const known = new Set(await knownKeys(old))
  const unknown = old.filter((key) => !known.has(key))
  for (const key of unknown) await deleteMedia(key)
  return unknown.length
}
