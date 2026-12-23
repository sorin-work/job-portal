import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, open, readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import logger from '@adonisjs/core/services/logger'
import type { HttpContext } from '@adonisjs/core/http'
import type { MultipartFile } from '@adonisjs/core/bodyparser'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DOCUMENT_TYPES, documentType, type DocumentType } from '#domain/project_start'
import type ProjectDocument from '#models/project_document'
import { storageRoot } from '#services/cv_storage'

/**
 * Documents handed in for a project, on disk next to the CVs, under names the
 * app makes up. Nothing a user sends ends up in a path, and there is no way
 * to a file but the two routes that ask who is asking.
 */

const FOLDER = 'project-documents'
const KEY = new RegExp(`^${FOLDER}/[0-9a-f-]{36}\\.(pdf|jpg|png)$`)

export class DocumentRejected extends Error {}

function absolute(key: string) {
  if (!KEY.test(key)) throw new Error(`Refusing an unexpected storage key: ${key}`)
  return join(storageRoot(), key)
}

/** Looks at the first bytes and copies the file. The size was checked before. */
export async function storeDocument(
  file: MultipartFile
): Promise<{ key: string; type: DocumentType; size: number }> {
  if (!file.tmpPath) throw new DocumentRejected('The upload did not arrive. Please try again.')
  const head = new Uint8Array(8)
  const handle = await open(file.tmpPath, 'r')
  try {
    await handle.read(head, 0, head.length, 0)
  } finally {
    await handle.close()
  }
  const type = documentType(head)
  if (!type) {
    throw new DocumentRejected('This is not a PDF, JPEG or PNG file, whatever its name says.')
  }
  const key = `${FOLDER}/${randomUUID()}.${type}`
  await mkdir(join(storageRoot(), FOLDER), { recursive: true })
  await copyFile(file.tmpPath, absolute(key))
  const { size } = await stat(absolute(key))
  return { key, type, size }
}

export async function documentExists(key: string) {
  const info = await stat(absolute(key)).catch(() => null)
  return info?.isFile() ?? false
}

/**
 * For a controller that has made sure of who is asking. Always as a download:
 * a file from somebody else is not opened on the address of this site.
 */
export async function sendDocument(document: ProjectDocument, response: HttpContext['response']) {
  const { fileKey, name, type } = document
  if (!fileKey || !(await documentExists(fileKey))) return response.notFound()
  response.header('content-type', DOCUMENT_TYPES[type].contentType)
  response.header(
    'content-disposition',
    `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`
  )
  response.header('cache-control', 'private, no-store')
  response.header('x-content-type-options', 'nosniff')
  return response.stream(createReadStream(absolute(fileKey)))
}

/** One that cannot be deleted now is found by `deleteUnknownDocuments` later. */
export async function deleteDocuments(keys: Array<string | null>) {
  for (const key of keys) {
    if (!key) continue
    try {
      await rm(absolute(key), { force: true })
    } catch (error) {
      logger.error({ err: error, key }, 'could not delete a document of a project')
    }
  }
}

/** The files go once it is certain that nothing points to them any more. */
export function deleteAfter(trx: TransactionClientContract, keys: Array<string | null>) {
  if (keys.some(Boolean)) trx.after('commit', () => deleteDocuments(keys))
}

/** Files without a row. Young ones are left alone: their row may be on its way. */
export async function deleteUnknownDocuments(
  olderThan: Date,
  known: (keys: string[]) => Promise<string[]>
) {
  const names = await readdir(join(storageRoot(), FOLDER)).catch(() => [] as string[])
  const old: string[] = []
  for (const name of names) {
    const key = `${FOLDER}/${name}`
    if (!KEY.test(key)) continue
    const info = await stat(absolute(key)).catch(() => null)
    if (info && info.mtime < olderThan) old.push(key)
  }
  if (!old.length) return 0
  const kept = new Set(await known(old))
  const unknown = old.filter((key) => !kept.has(key))
  await deleteDocuments(unknown)
  return unknown.length
}
