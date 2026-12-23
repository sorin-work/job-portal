import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import ProjectAgreement from '#models/project_agreement'
import ProjectDocument from '#models/project_document'
import type ProjectPerson from '#models/project_person'
import ProjectStepMark from '#models/project_step_mark'
import { AGREEMENT_KEEP_YEARS, DOCUMENT_KEEP_DAYS } from '#domain/project_start'
import { isDayOver } from '#domain/projects'
import { deleteAfter, deleteUnknownDocuments } from '#services/start_files'

/**
 * What stays of a list when somebody is out of a project, and until when.
 * What was signed stays, because it is an agreement between two sides;
 * everything else has no purpose any more and goes. The table is in
 * docs/project-start.md.
 */

type Trx = TransactionClientContract
type DocumentQuery = ModelQueryBuilderContract<typeof ProjectDocument>

/**
 * For a place that ends, whoever ended it, in the transaction that ends it.
 * Needs the project locked.
 */
export async function endStartOf(person: ProjectPerson, trx: Trx) {
  await dropDocuments(
    ProjectDocument.query({ client: trx }).where('person_id', person.id).orderBy('id'),
    trx
  )
  await ProjectStepMark.query({ client: trx }).where('person_id', person.id).delete()
}

/** The same when the account goes. What they signed is kept for some years from now on. */
export async function forgetStartOf(person: ProjectPerson, trx: Trx) {
  await endStartOf(person, trx)
  await ProjectAgreement.query({ client: trx })
    .where('person_id', person.id)
    .update({ account_deleted_at: new Date() })
}

/** Rows and files. Answers how many. */
export async function dropDocuments(query: DocumentQuery, trx: Trx) {
  const documents = await query
  if (!documents.length) return 0
  await ProjectDocument.query({ client: trx })
    .whereIn(
      'id',
      documents.map(({ id }) => id)
    )
    .delete()
  deleteAfter(
    trx,
    documents.map(({ fileKey }) => fileKey)
  )
  return documents.length
}

/**
 * The scheduler's part: files that were accepted long enough ago, documents of
 * projects that are over and of companies nobody works for, agreements after
 * the years they are kept, and files that lost their row. Answers how many
 * files and agreements went.
 */
export async function tidyStart(now = DateTime.now()) {
  // Accepted stays accepted; only the file goes.
  let files = await forgetFiles((query) =>
    query
      .where('status', 'accepted')
      .where('checked_at', '<=', now.minus({ days: DOCUMENT_KEEP_DAYS }).toJSDate())
  )

  const ended: Array<{ id: number; ends_on: string }> = await db
    .from('projects')
    .where('ends_on', '<', now.toSQLDate()!)
    .whereExists((q) =>
      q
        .from('project_documents as d')
        .join('project_steps as s', 's.id', 'd.step_id')
        .whereRaw('s.project_id = projects.id')
        .whereNotNull('d.file_key')
    )
    .orderBy('id')
    .select('id', db.raw("to_char(ends_on, 'YYYY-MM-DD') as ends_on"))
  for (const { id, ends_on: endsOn } of ended) {
    if (!isDayOver(endsOn, now.toJSDate())) continue
    files += await db.transaction(async (trx) => {
      // The last day may have been moved since the list was read.
      const over = { id, ends_on: endsOn }
      if (!(await trx.from('projects').where(over).forUpdate().first())) return 0
      const ofProject = () =>
        ProjectDocument.query({ client: trx }).whereHas('step', (step) =>
          step.where('project_id', id)
        )
      // Nobody looked at it, so nothing can be said about it. If the project
      // goes on after all, they are asked again.
      const waiting = await dropDocuments(ofProject().where('status', 'waiting'), trx)
      return (
        waiting +
        (await forgetFiles(
          (query) => query.whereHas('step', (step) => step.where('project_id', id)),
          trx
        ))
      )
    })
  }

  // Nobody is left in the company who could look at them.
  files += await db.transaction((trx) =>
    dropDocuments(
      ProjectDocument.query({ client: trx }).whereHas('step', (step) =>
        step.whereHas('project', (project) =>
          project.whereHas('company', (company) =>
            company.where('is_house', false).whereDoesntHave('members', () => {})
          )
        )
      ),
      trx
    )
  )

  const agreements = await ProjectAgreement.query()
    .where('account_deleted_at', '<', now.minus({ years: AGREEMENT_KEEP_YEARS }).toJSDate())
    .delete()

  files += await deleteUnknownDocuments(now.minus({ days: 1 }).toJSDate(), async (keys) => {
    const rows = await ProjectDocument.query().whereIn('file_key', keys).select('file_key')
    return rows.map((row) => row.fileKey!)
  })
  return { files, agreements: Number(agreements) }
}

/** Deletes the files of these documents and keeps what became of them. */
async function forgetFiles(
  which: (query: DocumentQuery) => unknown,
  client?: Trx
): Promise<number> {
  if (!client) return db.transaction((trx) => forgetFiles(which, trx))
  const query = ProjectDocument.query({ client }).whereNotNull('file_key').orderBy('id').forUpdate()
  which(query)
  const documents = await query
  for (const document of documents) {
    const { fileKey } = document
    await document.merge({ fileKey: null }).save()
    deleteAfter(client, [fileKey])
  }
  return documents.length
}
