import { open } from 'node:fs/promises'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import router from '@adonisjs/core/services/router'
import type { MultipartFile } from '@adonisjs/core/bodyparser'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import CaseAttempt from '#models/case_attempt'
import CaseDocument from '#models/case_document'
import WrittenCase from '#models/written_case'
import { looksLikePdf } from '#domain/pdf'
import { CASE_DOCUMENTS_MAX, cleanFileName } from '#domain/written_case'
import { deleteUnknownMedia, mediaPath, storeMedia } from '#services/media_storage'
import { deleteFiles } from '#services/recording_service'

/**
 * The documents of a case and the files of both sides. Every file is a PDF,
 * belongs to exactly one row and is only served by the route behind
 * `caseFileUrl`, as a download.
 */

/** Something that cannot be done now; the message is for the person who tried. */
export class CaseRefused extends Error {}

type Trx = TransactionClientContract

/** What the page says about a file is a claim; the first bytes are not. */
export async function storePdf(file: MultipartFile, otherwise: string) {
  if (!file.tmpPath) throw new CaseRefused('The file did not arrive. Please try again.')
  const handle = await open(file.tmpPath, 'r')
  try {
    const head = new Uint8Array(5)
    await handle.read(head, 0, 5, 0)
    if (!looksLikePdf(head)) {
      throw new CaseRefused(
        'This is not a PDF, whatever its name says. Other programs can save or print as PDF.'
      )
    }
  } finally {
    await handle.close()
  }
  return {
    fileKey: await storeMedia('cases', 'pdf', file.tmpPath),
    fileName: cleanFileName(file.clientName, otherwise),
    fileSize: file.size,
  }
}

export type StoredPdf = Awaited<ReturnType<typeof storePdf>>

/* -------------------------------------------------------------- documents */

/** The documents of a case as it is now. */
export function documentsOf(caseId: number, trx?: Trx) {
  return CaseDocument.query(trx ? { client: trx } : undefined)
    .where('case_id', caseId)
    .whereNull('removed_at')
    .orderBy('id')
}

/** Locks the case, so that nobody starts with documents that are changing. */
function lockedCase(jobId: number, trx: Trx) {
  return WrittenCase.query({ client: trx }).where('job_id', jobId).forUpdate().first()
}

export async function addDocument(
  jobId: number,
  title: string,
  content: { body: string } | StoredPdf
) {
  try {
    return await db.transaction(async (trx) => {
      const found = await lockedCase(jobId, trx)
      if (!found) throw new CaseRefused('Save the case first.')
      const documents = await documentsOf(found.id, trx)
      if (documents.length >= CASE_DOCUMENTS_MAX) {
        throw new CaseRefused(
          `A case has at most ${CASE_DOCUMENTS_MAX} documents. Remove one first.`
        )
      }
      const kind = 'body' in content ? 'text' : 'pdf'
      return CaseDocument.create({ caseId: found.id, title, kind, ...content }, { client: trx })
    })
  } catch (error) {
    if ('fileKey' in content) await deleteFiles([content.fileKey])
    throw error
  }
}

/** Kept, but not part of the case any more, while an attempt began with it. */
export async function removeDocument(jobId: number, documentId: number): Promise<boolean> {
  const files: string[] = []
  const removed = await db.transaction(async (trx) => {
    const found = await lockedCase(jobId, trx)
    const document = found && (await documentsOf(found.id, trx).where('id', documentId).first())
    if (!document) return false
    if (await isInUse(document.id, trx)) {
      await document.merge({ removedAt: DateTime.now() }).save()
    } else {
      if (document.fileKey) files.push(document.fileKey)
      await document.delete()
    }
    return true
  })
  await deleteFiles(files)
  return removed
}

const WITH_DOCUMENT = `task->'documents' @> jsonb_build_array(jsonb_build_object('id', ?::int))`

async function isInUse(documentId: number, trx: Trx) {
  const row = await trx.from('case_attempts').whereRaw(WITH_DOCUMENT, [documentId]).first()
  return row !== null
}

/** For a copy of an advert, which starts with the same case and files of its own. */
export async function copyCase(fromJobId: number, toJobId: number, trx: Trx) {
  const original = await lockedCase(fromJobId, trx)
  if (!original) return
  const { enabled, title, text, minutes, points, suggestsScores } = original
  const copy = await WrittenCase.create(
    { jobId: toJobId, enabled, title, text, minutes, points, suggestsScores },
    { client: trx }
  )
  for (const document of await documentsOf(original.id, trx)) {
    const { kind, body, fileKey, fileName, fileSize } = document
    await CaseDocument.create(
      {
        caseId: copy.id,
        title: document.title,
        kind,
        body,
        fileKey: fileKey && (await storeMedia('cases', 'pdf', mediaPath(fileKey))),
        fileName,
        fileSize,
      },
      { client: trx }
    )
  }
}

/* --------------------------------------------------------------- deleting */

/** The files behind an advert, asked for before it is deleted. The rows go with it. */
export async function caseFilesOfAdvert(jobId: number): Promise<string[]> {
  const documents = await CaseDocument.query()
    .whereNotNull('file_key')
    .whereHas('case', (q) => q.where('job_id', jobId))
    .select('file_key')
  const answers = await CaseAttempt.query()
    .whereNotNull('file_key')
    .whereHas('application', (q) => q.where('job_id', jobId))
    .select('file_key')
  return [...documents, ...answers].map((row) => row.fileKey!)
}

/** For deleting an account. Answers the files, to delete once the rows are gone. */
export async function removeCaseAttempts(applicationIds: number[], trx: Trx): Promise<string[]> {
  // The same order as every change of an attempt, so that neither waits for the other.
  await trx
    .from('applications')
    .whereIn('id', applicationIds)
    .orderBy('id')
    .forUpdate()
    .select('id')
  const rows = await trx
    .from('case_attempts')
    .whereIn('application_id', applicationIds)
    .delete()
    .returning('file_key')
  return rows.map((row) => row.file_key as string | null).filter((key) => key !== null)
}

const UNKNOWN_AFTER_HOURS = 24

/** For the scheduler: documents nobody needs any more, and files without a row. */
export async function sweepCaseFiles(): Promise<number> {
  const unused = await CaseDocument.query()
    .whereNotNull('removed_at')
    .whereNotExists((q) =>
      q
        .from('case_attempts')
        .whereRaw(
          `task->'documents' @> jsonb_build_array(jsonb_build_object('id', case_documents.id))`
        )
    )
  const files: string[] = []
  for (const document of unused) {
    await document.delete()
    if (document.fileKey) files.push(document.fileKey)
  }
  await deleteFiles(files)

  const before = DateTime.now().minus({ hours: UNKNOWN_AFTER_HOURS }).toJSDate()
  const unknown = await deleteUnknownMedia('cases', before, async (keys) => {
    const documents = await CaseDocument.query().whereIn('file_key', keys).select('file_key')
    const answers = await CaseAttempt.query().whereIn('file_key', keys).select('file_key')
    return [...documents, ...answers].map((row) => row.fileKey!)
  })
  return files.length + unknown
}

/* ----------------------------------------------------------------- opening */

export const CASE_FILE_KINDS = ['document', 'answer'] as const
export type CaseFileKind = (typeof CASE_FILE_KINDS)[number]

/**
 * A link to download a file. Whoever opens it is asked for their rights again,
 * see `fileToOpen`; the signature only stops old links from working. For
 * somebody whose clock is running it has to hold for as long as their time.
 */
export function caseFileUrl(kind: CaseFileKind, id: number, seconds = 60 * 60) {
  return router
    .builder()
    .params({ kind, id })
    .makeSigned('case.file', { expiresIn: `${Math.ceil(seconds)}s` })
}
