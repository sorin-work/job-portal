import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { MultipartFile } from '@adonisjs/core/bodyparser'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Company from '#models/company'
import type Project from '#models/project'
import ProjectAgreement from '#models/project_agreement'
import ProjectDocument from '#models/project_document'
import type ProjectPerson from '#models/project_person'
import ProjectStep from '#models/project_step'
import ProjectStepMark from '#models/project_step_mark'
import type User from '#models/user'
import StartDocumentsNotification from '#mails/start_documents_notification'
import { renderMarkdown } from '#domain/markdown'
import {
  SIGN_STATEMENT,
  documentName,
  type AgreementRecord,
  type StepKind,
} from '#domain/project_start'
import { mailAddressesOf } from '#services/company_people'
import { hashRecord } from '#services/offer_service'
import { ProjectRefused, findPlace, lockProject } from '#services/project_places'
import { deleteAfter, deleteDocuments, storeDocument } from '#services/start_files'
import { onHold } from '#services/start_progress'

/** What a person does on their own list. */

type Trx = TransactionClientContract
type Mine = {
  person: ProjectPerson
  project: Project
  company: Company
  step: ProjectStep
  trx: Trx
}

const CHANGED = 'The text has changed since you opened the page. Please read it again.'

/**
 * Runs `work` with the account and the project locked, in this order, and
 * only for somebody who has a place, on a step that is asked of them.
 */
async function answer<T>(
  user: User,
  placeId: number,
  stepId: number,
  kind: StepKind,
  work: (mine: Mine) => Promise<T>
): Promise<T> {
  return db.transaction(async (trx) => {
    await trx.from('users').where('id', user.id).forUpdate().select('id')
    const { projectId } = await findPlace(user.id, placeId, trx)
    const project = await lockProject(projectId, trx)
    const person = await findPlace(user.id, placeId, trx)
    if (person.status !== 'placed') {
      throw new ProjectRefused('You do not have a place in this project any more.')
    }
    const hold = await onHold(project, trx)
    if (hold) throw new ProjectRefused(hold)
    const step = await ProjectStep.query({ client: trx })
      .where({ id: stepId, project_id: projectId, kind })
      .first()
    if (!step) throw new ProjectRefused('The company has taken this off the list.')
    const waived = await ProjectStepMark.query({ client: trx })
      .where({ person_id: person.id, step_id: step.id, kind: 'waived' })
      .first()
    if (waived) throw new ProjectRefused('The company does not need this from you.')
    const result = await work({ person, project, company: person.project.company, step, trx })
    // They are on it, so a reminder helps again.
    await trx.from('project_start_reminders').where('user_id', user.id).update({ unheard: 0 })
    return result
  })
}

/** "I have read this". `revision` is that of the text on the page. */
export function confirmReading(user: User, placeId: number, stepId: number, revision: number) {
  return answer(user, placeId, stepId, 'read', async ({ person, step, trx }) => {
    if (revision !== step.revision) throw new ProjectRefused(CHANGED)
    const of = { personId: person.id, stepId: step.id, kind: 'read' as const }
    const mark = await ProjectStepMark.query({ client: trx })
      .where({ person_id: person.id, step_id: step.id, kind: 'read' })
      .first()
    if (mark) await mark.merge({ revision, createdAt: DateTime.now() }).save()
    else await ProjectStepMark.create({ ...of, revision }, { client: trx })
  })
}

export function tickForPerson(user: User, placeId: number, stepId: number, done: boolean) {
  return answer(user, placeId, stepId, 'todo', async ({ person, step, trx }) => {
    if (step.tickedBy !== 'person') throw new ProjectRefused('The company does this.')
    const mark = await ProjectStepMark.query({ client: trx })
      .where({ person_id: person.id, step_id: step.id, kind: 'ticked' })
      .first()
    if (!done) await mark?.delete()
    else if (!mark) {
      await ProjectStepMark.create(
        { personId: person.id, stepId: step.id, kind: 'ticked' },
        { client: trx }
      )
    }
  })
}

/* ---------------------------------------------------------------- signing */

/** The text with everything around it, as it is shown, hashed and kept. */
export function agreementOf(
  step: ProjectStep,
  project: Project,
  company: Company,
  user: Pick<User, 'fullName'>
) {
  const record: AgreementRecord = {
    format: 1,
    step: step.id,
    version: step.revision,
    company: company.name,
    client: project.client,
    project: project.title,
    person: user.fullName,
    title: step.title,
    html: renderMarkdown(step.body!),
    statement: SIGN_STATEMENT,
  }
  const text = JSON.stringify(record, null, 2)
  return { record, text, hash: hashRecord(text) }
}

export const readAgreement = (agreement: ProjectAgreement): AgreementRecord =>
  JSON.parse(agreement.record)

/**
 * The tick and the typed name, as for an offer. Counts for exactly the text
 * whose hash the page had. False when it was signed by the first of two clicks.
 */
export function signStep(
  user: User,
  placeId: number,
  stepId: number,
  signature: { name: string; hash: string }
) {
  return answer(user, placeId, stepId, 'sign', async (mine) => {
    const { person, project, company, step, trx } = mine
    if (!user.isVerified) throw new ProjectRefused('Please confirm your email address first.')
    const last = await ProjectAgreement.query({ client: trx })
      .where({ person_id: person.id, step_id: step.id })
      .orderBy('revision', 'desc')
      .first()
    if (last?.recordHash === signature.hash) return false
    if (last && last.revision >= step.validFrom) {
      throw new ProjectRefused('You have signed this already.')
    }
    const { text, hash } = agreementOf(step, project, company, user)
    if (hash !== signature.hash) throw new ProjectRefused(CHANGED)
    await ProjectAgreement.create(
      {
        companyId: company.id,
        projectId: project.id,
        stepId: step.id,
        personId: person.id,
        revision: step.revision,
        record: text,
        recordHash: hash,
        signedName: signature.name,
        signedAt: DateTime.now(),
      },
      { client: trx }
    )
    return true
  })
}

/* -------------------------------------------------------------- documents */

/**
 * Hands in a file, or another one while nobody has looked at the first. The
 * team hears of it when no other document of the project is waiting already.
 */
export async function handIn(user: User, placeId: number, stepId: number, file: MultipartFile) {
  // Before the file is stored: this alone answers most of what can be wrong.
  await findPlace(user.id, placeId)
  const stored = await storeDocument(file)
  try {
    await answer(user, placeId, stepId, 'document', async ({ person, project, step, trx }) => {
      const before = await ProjectDocument.query({ client: trx })
        .where({ person_id: person.id, step_id: step.id })
        .first()
      if (before?.status === 'accepted') {
        throw new ProjectRefused('The company has accepted your document already.')
      }
      const waiting = await ProjectDocument.query({ client: trx })
        .where('status', 'waiting')
        .whereHas('step', (other) => other.where('project_id', project.id))
        .first()
      if (before) {
        await before.delete()
        deleteAfter(trx, [before.fileKey])
      }
      await ProjectDocument.create(
        {
          personId: person.id,
          stepId: step.id,
          status: 'waiting',
          name: documentName(file.clientName, stored.type),
          type: stored.type,
          size: stored.size,
          fileKey: stored.key,
        },
        { client: trx }
      )
      if (!waiting) await tellTeam(project, trx)
    })
  } catch (error) {
    await deleteDocuments([stored.key])
    throw error
  }
}

async function tellTeam(project: Project, trx: Trx) {
  const team = await mailAddressesOf(project.companyId, 'applications', 'company', {
    needs: 'projects.manage',
    trx,
  })
  if (!team.length) return
  await mail.sendLater(new StartDocumentsNotification(team, project), { client: trx })
}

/** Until somebody has looked at it, the document is theirs to take back. */
export function takeBack(user: User, placeId: number, stepId: number) {
  return answer(user, placeId, stepId, 'document', async ({ person, step, trx }) => {
    const document = await ProjectDocument.query({ client: trx })
      .where({ person_id: person.id, step_id: step.id })
      .first()
    if (!document) return
    if (document.status !== 'waiting') {
      throw new ProjectRefused('The company has looked at it already.')
    }
    await document.delete()
    deleteAfter(trx, [document.fileKey])
  })
}
