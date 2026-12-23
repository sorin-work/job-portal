import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Company from '#models/company'
import type Project from '#models/project'
import ProjectAgreement from '#models/project_agreement'
import ProjectDocument from '#models/project_document'
import ProjectPerson from '#models/project_person'
import ProjectStep from '#models/project_step'
import ProjectStepMark from '#models/project_step_mark'
import type User from '#models/user'
import StartNewsNotification from '#mails/start_news_notification'
import { markdownToText } from '#domain/markdown'
import { STEP_LIMITS, isText, isSettled, type StepKind, type TickedBy } from '#domain/project_start'
import { ProjectRefused, lockProject } from '#services/project_places'
import { offeredTests } from '#services/skill_test_service'
import { deleteAfter } from '#services/start_files'
import { dropDocuments } from '#services/start_leftovers'
import { placedIn, progressFor, progressOf, type OneProgress } from '#services/start_progress'

/**
 * The list of a project and what the team does with it. Every change holds
 * the lock on the project, so that who is ready at that moment is certain.
 */

type Trx = TransactionClientContract

export type StepData = {
  title: string
  body: string | null
}
export type NewStep = StepData & {
  kind: StepKind
  skillTestId: number | null
  tickedBy: TickedBy | null
}

const people = (count: number) => (count === 1 ? 'One person' : `${count} people`)

/**
 * Runs `work` with the project locked. Whoever had nothing left to do before
 * and has something after it gets an email; the others find it on the list
 * they are working on.
 */
async function change<T>(
  project: Project,
  /** `asks`: it can give people something to do. `tells`: `work` tells them itself. */
  options: { asks: boolean; tells?: boolean },
  work: (locked: Project, trx: Trx) => Promise<T>
): Promise<T> {
  return db.transaction(async (trx) => {
    const locked = await lockProject(project.id, trx)
    if (locked.state === 'over') throw new ProjectRefused('The project is over.')
    if (options.asks) {
      const company = await Company.findOrFail(locked.companyId, { client: trx })
      if (company.isSuspended) {
        throw new ProjectRefused('Your company is suspended, so nobody can be asked for anything.')
      }
    }
    if (options.tells) return work(locked, trx)
    const before = await idlePeople(locked, trx)
    const result = await work(locked, trx)
    const after = await idlePeople(locked, trx)
    const idle = new Set(after.map((person) => person.id))
    for (const person of before.filter(({ id }) => !idle.has(id))) {
      await tell(person, trx)
    }
    return result
  })
}

/** Who has a place and nothing to do for it. */
async function idlePeople(project: Project, trx: Trx) {
  const placed = await placedIn([project.id], trx)
  const all = await progressOf(placed, trx)
  return placed.filter((person) => !all.get(person.id)!.withPerson.length)
}

async function tell(person: ProjectPerson, trx: Trx, stepId?: number) {
  const message = await StartNewsNotification.about(person.id, stepId ?? null, trx)
  if (message) await mail.sendLater(message, { client: trx })
}

async function findStep(project: Project, stepId: number, trx: Trx) {
  const step = await ProjectStep.query({ client: trx })
    .where({ id: stepId, project_id: project.id })
    .first()
  if (!step) throw new ProjectRefused('This step is not on the list any more.')
  return step
}

/* ---------------------------------------------------------------- the steps */

/**
 * Everybody with a place gets the new step. For those who are ready the team
 * decides: `forReady` has to be said when there are any.
 */
export async function addStep(
  project: Project,
  actor: User,
  data: NewStep,
  forReady: boolean | undefined
) {
  return change(project, { asks: true }, async (locked, trx) => {
    refuseEmpty(data.kind, data.body)
    const steps = await ProjectStep.query({ client: trx }).where('project_id', locked.id)
    if (steps.length >= STEP_LIMITS.steps) {
      throw new ProjectRefused(`A list has ${STEP_LIMITS.steps} steps at most.`, 'title')
    }
    if (data.skillTestId !== null) {
      if (!(await offeredTests(trx).where('id', data.skillTestId).first())) {
        throw new ProjectRefused('This test is not offered at the moment.', 'skillTestId')
      }
      if (steps.some((step) => step.skillTestId === data.skillTestId)) {
        throw new ProjectRefused('This test is on the list already.', 'skillTestId')
      }
    }
    const placed = await placedIn([locked.id], trx)
    const all = await progressOf(placed, trx)
    const ready = placed.filter((person) => all.get(person.id)!.ready)
    if (ready.length && forReady === undefined) {
      throw new ProjectRefused(
        `${people(ready.length)} ${ready.length === 1 ? 'is' : 'are'} ready already. Choose whether they have to do this as well.`,
        'forReady'
      )
    }
    const step = await ProjectStep.create(
      {
        ...data,
        projectId: locked.id,
        position: Math.max(0, ...steps.map((other) => other.position)) + 1,
        revision: 1,
        validFrom: 1,
        askedAt: DateTime.now(),
        createdById: actor.id,
      },
      { client: trx }
    )
    if (!forReady) await waiveFor(ready, step, actor, trx)
    return { step, spared: forReady ? 0 : ready.length }
  })
}

/** HTML in a text is dropped, and nobody can agree to what is left of nothing but that. */
function refuseEmpty(kind: StepKind, body: string | null) {
  if (isText(kind) && !markdownToText(body ?? '')) {
    throw new ProjectRefused('There is nothing to read in this text.', 'body')
  }
}

async function waiveFor(who: ProjectPerson[], step: ProjectStep, actor: User, trx: Trx) {
  if (!who.length) return
  await ProjectStepMark.createMany(
    who.map((person) => ({
      stepId: step.id,
      personId: person.id,
      kind: 'waived' as const,
      byId: actor.id,
    })),
    { client: trx }
  )
}

/**
 * Another title or text. What was signed stays as it was signed. Whether it
 * still counts is for the team to say as soon as somebody has gone through
 * the text: `again`. `revision` is what the form was filled in from.
 */
export async function updateStep(
  project: Project,
  stepId: number,
  data: StepData,
  options: { revision: number; again: boolean | undefined }
) {
  return change(project, { asks: true }, async (locked, trx) => {
    const step = await findStep(locked, stepId, trx)
    if (step.title === data.title && step.body === data.body) return { step, again: 0 }
    refuseEmpty(step.kind, data.body)
    if (step.revision !== options.revision) {
      throw new ProjectRefused(
        'Somebody else in your team has changed this step since you opened it. Copy what you wrote, reload the page and look at theirs first.',
        'title'
      )
    }
    step.merge({ ...data, revision: step.revision + 1 })
    let again = 0
    if (isText(step.kind)) {
      const placed = await placedIn([locked.id], trx)
      const all = await progressOf(placed, trx)
      const through = [...all.values()].filter((one) => stateIn(one, step) === 'done').length
      if (through && options.again === undefined) {
        const verb = step.kind === 'sign' ? 'signed' : 'read'
        throw new ProjectRefused(
          `${people(through)} ${through === 1 ? 'has' : 'have'} ${verb} the text as it was. Choose whether that still counts.`,
          'again'
        )
      }
      // When nobody is through with it, only the new text can count.
      if (options.again || !through) step.validFrom = step.revision
      if (options.again) {
        step.askedAt = DateTime.now()
        again = through
      }
    }
    await step.save()
    return { step, again }
  })
}

/** What was signed for it stays, with its title and text. Files go. */
export async function removeStep(project: Project, stepId: number) {
  return change(project, { asks: false }, async (locked, trx) => {
    const step = await findStep(locked, stepId, trx)
    await dropDocuments(ProjectDocument.query({ client: trx }).where('step_id', step.id), trx)
    await step.delete()
    return step
  })
}

/** One up or one down. The order is only for the eye: everything can be done in any. */
export async function moveStep(project: Project, stepId: number, by: -1 | 1) {
  await change(project, { asks: false }, async (locked, trx) => {
    const step = await findStep(locked, stepId, trx)
    const steps = await ProjectStep.query({ client: trx })
      .where('project_id', locked.id)
      .orderBy('position')
      .orderBy('id')
    const from = steps.findIndex((other) => other.id === step.id)
    const to = from + by
    if (to < 0 || to >= steps.length) return
    ;[steps[from], steps[to]] = [steps[to], steps[from]]
    for (const [index, other] of steps.entries()) {
      if (other.position !== index + 1) await other.merge({ position: index + 1 }).save()
    }
  })
}

/** For a copy of a project: the list, without anybody on it. */
export async function copySteps(from: number, to: number, actor: User, trx: Trx) {
  const steps = await ProjectStep.query({ client: trx })
    .where('project_id', from)
    .orderBy('position')
    .orderBy('id')
  await ProjectStep.createMany(
    steps.map(({ kind, title, body, skillTestId, tickedBy }, index) => ({
      projectId: to,
      kind,
      title,
      body,
      skillTestId,
      tickedBy,
      position: index + 1,
      revision: 1,
      validFrom: 1,
      askedAt: DateTime.now(),
      createdById: actor.id,
    })),
    { client: trx }
  )
}

const stateIn = ({ steps, states }: OneProgress, step: ProjectStep) =>
  states[steps.findIndex((other) => other.id === step.id)]

/** From people whose accounts are gone. The project they signed for has to stay. */
export async function hasAgreements(projectId: number, trx?: Trx) {
  const first = await ProjectAgreement.query({ client: trx }).where('project_id', projectId).first()
  return first !== null
}

/* --------------------------------------------------------------- one person */

async function findPlaced(project: Project, personId: number, actor: User, trx: Trx) {
  const person = await ProjectPerson.query({ client: trx })
    .where({ id: personId, project_id: project.id })
    .first()
  if (person?.status !== 'placed') {
    throw new ProjectRefused('This person has no place in the project any more.')
  }
  // An admin works for the board's own company and may have a place from before.
  if (person.candidateId === actor.id) {
    throw new ProjectRefused('This is your own place. Somebody else in the company has to do this.')
  }
  return person
}

const markOf = (personId: number, stepId: number, kind: ProjectStepMark['kind'], trx: Trx) =>
  ProjectStepMark.query({ client: trx }).where({ person_id: personId, step_id: stepId, kind })

/** The company's own part of the list: done, or not done after all. */
export async function tickForCompany(
  project: Project,
  actor: User,
  personId: number,
  stepId: number,
  done: boolean
) {
  return change(project, { asks: false }, async (locked, trx) => {
    const person = await findPlaced(locked, personId, actor, trx)
    const step = await findStep(locked, stepId, trx)
    if (step.kind !== 'todo' || step.tickedBy !== 'company') {
      throw new ProjectRefused('Only the person can do this.')
    }
    const mark = await markOf(person.id, step.id, 'ticked', trx).first()
    if (done && !mark) {
      await ProjectStepMark.create(
        { personId: person.id, stepId: step.id, kind: 'ticked', byId: actor.id },
        { client: trx }
      )
    }
    if (!done) await mark?.delete()
    return step
  })
}

/** Not needed from one person, or needed after all. */
export async function waive(
  project: Project,
  actor: User,
  personId: number,
  stepId: number,
  waived: boolean
) {
  return change(project, { asks: !waived }, async (locked, trx) => {
    const person = await findPlaced(locked, personId, actor, trx)
    const step = await findStep(locked, stepId, trx)
    const mark = await markOf(person.id, step.id, 'waived', trx).first()
    if (!waived) await mark?.delete()
    else if (!mark) {
      const one = await progressFor(person, trx)
      if (isSettled(stateIn(one, step))) {
        throw new ProjectRefused('This is done already.')
      }
      await waiveFor([person], step, actor, trx)
      // A file that is not needed has no reason to be here.
      await dropDocuments(
        ProjectDocument.query({ client: trx }).where({ person_id: person.id, step_id: step.id }),
        trx
      )
    }
    return step
  })
}

/**
 * A document is accepted, or refused with a reason the person reads. The id is
 * that of the file that was looked at: another one has another. A refused file
 * is deleted at once.
 */
export async function checkDocument(
  project: Project,
  actor: User,
  documentId: number,
  verdict: { accepted: boolean; reason: string | null }
) {
  return change(project, { asks: false, tells: true }, async (locked, trx) => {
    const document = await ProjectDocument.query({ client: trx })
      .where('id', documentId)
      .whereHas('step', (step) => step.where('project_id', locked.id))
      .first()
    if (!document) {
      throw new ProjectRefused(
        'This document is not here any more. They may have handed in another one: please look again.'
      )
    }
    const person = await findPlaced(locked, document.personId, actor, trx)
    if (document.status !== 'waiting') {
      throw new ProjectRefused('Somebody in your team has looked at this document already.')
    }
    const step = await findStep(locked, document.stepId, trx)
    const { fileKey } = document
    await document
      .merge({
        status: verdict.accepted ? 'accepted' : 'refused',
        reason: verdict.accepted ? null : verdict.reason,
        fileKey: verdict.accepted ? fileKey : null,
        checkedById: actor.id,
        checkedAt: DateTime.now(),
      })
      .save()
    if (!verdict.accepted) {
      deleteAfter(trx, [fileKey])
      await tell(person, trx, step.id)
    }
    return step
  })
}
