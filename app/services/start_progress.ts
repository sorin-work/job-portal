import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Company from '#models/company'
import type Project from '#models/project'
import ProjectAgreement from '#models/project_agreement'
import ProjectDocument from '#models/project_document'
import ProjectPerson from '#models/project_person'
import ProjectStep from '#models/project_step'
import ProjectStepMark from '#models/project_step_mark'
import { progress, type PersonFacts, type Progress } from '#domain/project_start'
import { peopleOf } from '#services/company_people'
import { shownTests } from '#services/skill_test_service'

/**
 * Who is where before the start of a project, read from what was done. The
 * one place that works it out, for the pages, the emails and the reminders.
 */

type Trx = TransactionClientContract

export function stepsOf(projectIds: number[], trx?: Trx) {
  return ProjectStep.query({ client: trx })
    .whereIn('project_id', projectIds)
    .preload('skillTest')
    .orderBy('position')
    .orderBy('id')
}

export type OneProgress = Progress & {
  steps: ProjectStep[]
  documents: Map<number, ProjectDocument>
}

/** By the id of the place. Of tests nothing gets in but what `shownTests` tells. */
export async function progressOf(
  people: ProjectPerson[],
  trx?: Trx
): Promise<Map<number, OneProgress>> {
  const ids = people.map((person) => person.id)
  const steps = await stepsOf([...new Set(people.map((person) => person.projectId))], trx)
  const byProject = Map.groupBy(steps, (step) => step.projectId)
  // Most projects have no list, and then there is nothing to look up.
  const marks = steps.length
    ? await ProjectStepMark.query({ client: trx }).whereIn('person_id', ids)
    : []
  const signed: Array<{ person_id: number; step_id: number; revision: number }> = steps.length
    ? await ProjectAgreement.query({ client: trx })
        .whereIn('person_id', ids)
        .whereNotNull('step_id')
        .groupBy('person_id', 'step_id')
        .select('person_id', 'step_id')
        .max('revision as revision')
        .pojo()
    : []
  const documents = steps.length
    ? await ProjectDocument.query({ client: trx }).whereIn('person_id', ids)
    : []
  const shown = steps.some((step) => step.skillTestId !== null)
    ? await shownTests(
        people.map((person) => person.candidateId),
        trx
      )
    : new Map<number, Map<string, string>>()

  const marksOf = Map.groupBy(marks, (mark) => mark.personId)
  const signedOf = Map.groupBy(signed, (row) => row.person_id)
  const documentsOf = Map.groupBy(documents, (document) => document.personId)
  return new Map(
    people.map((person) => {
      const mine = byProject.get(person.projectId) ?? []
      const own = marksOf.get(person.id) ?? []
      const of = (kind: ProjectStepMark['kind']) =>
        new Set(own.filter((mark) => mark.kind === kind).map((mark) => mark.stepId))
      const files = new Map(
        (documentsOf.get(person.id) ?? []).map((document) => [document.stepId, document])
      )
      const passed = shown.get(person.candidateId)
      const facts: PersonFacts = {
        waived: of('waived'),
        ticked: of('ticked'),
        text: new Map([
          ...own
            .filter((mark) => mark.kind === 'read')
            .map((mark) => [mark.stepId, mark.revision!] as const),
          ...(signedOf.get(person.id) ?? []).map((row) => [row.step_id, row.revision] as const),
        ]),
        documents: new Map([...files].map(([stepId, { status }]) => [stepId, status])),
        shown: new Set(
          mine.filter((step) => step.skillTest && passed?.has(step.skillTest.slug)).map((s) => s.id)
        ),
      }
      return [person.id, { ...progress(mine, facts), steps: mine, documents: files }]
    })
  )
}

export async function progressFor(person: ProjectPerson, trx?: Trx): Promise<OneProgress> {
  const all = await progressOf([person], trx)
  return all.get(person.id)!
}

/** Those who have a list: everybody with a place, whether or not the project is closed. */
export function placedIn(projectIds: number[], trx?: Trx) {
  return ProjectPerson.query({ client: trx })
    .whereIn('project_id', projectIds)
    .where('status', 'placed')
    .orderBy('id')
}

/**
 * Why nobody can do anything on a list at the moment, or null. A closed
 * project takes nobody else; those who have a place go on.
 */
export async function onHold(project: Project, trx?: Trx): Promise<string | null> {
  if (project.state === 'over') return 'The project is over, so there is nothing left to do here.'
  const company = await Company.findOrFail(project.companyId, { client: trx })
  if (company.isSuspended) {
    return `${company.name} is suspended on this site at the moment, so nothing can be signed or handed in.`
  }
  const people = await peopleOf(company.id, trx)
  return people.length
    ? null
    : `Nobody works for ${company.name} on this site any more, so there is nothing to do here.`
}
