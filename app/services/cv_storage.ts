import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, open, rm, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import app from '@adonisjs/core/services/app'
import env from '#start/env'
import type { MultipartFile } from '@adonisjs/core/bodyparser'
import { looksLikePdf } from '#domain/pdf'

export const CV_MAX_BYTES = 5 * 1024 * 1024

/**
 * CVs are kept on disk under STORAGE_PATH (by default ./storage, outside
 * public/), under names the app makes up. Nothing a user sends ends up in a
 * path. Files are only ever served through the signed download route.
 */
export function storageRoot() {
  return resolve(env.get('STORAGE_PATH') ?? app.makePath('storage'))
}

function absolute(key: string) {
  if (!/^cvs\/[0-9a-f-]{36}\.pdf$/.test(key)) {
    throw new Error(`Refusing an unexpected storage key: ${key}`)
  }
  return join(storageRoot(), key)
}

export class CvRejected extends Error {}

/**
 * Checks the first bytes of an uploaded file and moves it into storage.
 * Size and extension are checked by the validator before this runs.
 */
export async function storeCv(file: MultipartFile): Promise<{ key: string; size: number }> {
  if (!file.tmpPath) throw new CvRejected('The upload did not arrive. Please try again.')
  const handle = await open(file.tmpPath, 'r')
  try {
    const head = new Uint8Array(5)
    await handle.read(head, 0, 5, 0)
    if (!looksLikePdf(head)) {
      throw new CvRejected('This file is not a PDF. Save your CV as PDF and upload it again.')
    }
  } finally {
    await handle.close()
  }

  const key = `cvs/${randomUUID()}.pdf`
  await mkdir(join(storageRoot(), 'cvs'), { recursive: true })
  await file.move(join(storageRoot(), 'cvs'), { name: key.slice(4), overwrite: false })
  const info = await stat(absolute(key))
  return { key, size: info.size }
}

/**
 * Applications keep their own copy, so a CV changed or deleted on the
 * profile later does not change what an employer received.
 */
export async function copyCv(key: string) {
  const copy = `cvs/${randomUUID()}.pdf`
  await copyFile(absolute(key), absolute(copy))
  return copy
}

export async function deleteCv(key: string | null) {
  if (!key) return
  await rm(absolute(key), { force: true })
}

export async function cvExists(key: string) {
  try {
    const info = await stat(absolute(key))
    return info.isFile()
  } catch {
    return false
  }
}

export function readCv(key: string) {
  return createReadStream(absolute(key))
}
