import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Company from '#models/company'
import Job from '#models/job'
import Project from '#models/project'
import ProjectPerson from '#models/project_person'
import type User from '#models/user'
import { cleanClient } from '#domain/house'
import type { JobSkill } from '#domain/matching'
import { ProjectRefused, countsOf, lockProject, tellPeople } from '#services/project_places'
import { copySteps, hasAgreements } from '#services/start_steps'

/** The projects of a company themselves. Who is in them: project_places.ts. */

export type ProjectData = {
  title: string
  description: string
  client?: string
  places: number
  startsOn: string
  endsOn: string | null
  skills: JobSkill[]
  adverts: number[]
}

/** Another company's project is not found, like everything of theirs. */
export function findProject(companyId: number, id: unknown) {
  return Project.query()
    .where('company_id', companyId)
    .where('id', Number(id) || 0)
    .preload('adverts', (job) => job.orderBy('jobs.id', 'desc'))
    .firstOrFail()
}

/** The company's own adverts among these ids. */
async function setAdverts(project: Project, ids: number[], trx: TransactionClientContract) {
  const own = await Job.query({ client: trx })
    .where('company_id', project.companyId)
    .whereIn('id', ids)
    .select('id')
  await project.related('adverts').sync(
    own.map((job) => job.id),
    true,
    trx
  )
}

const columns = ({ adverts: _, client, ...data }: ProjectData, company: Company) => ({
  ...data,
  client: company.isHouse ? cleanClient(client) : null,
})

export async function createProject(company: Company, actor: User, data: ProjectData) {
  return db.transaction(async (trx) => {
    const project = await Project.create(
      { ...columns(data, company), companyId: company.id, createdById: actor.id, revision: 1 },
      { client: trx }
    )
    await setAdverts(project, data.adverts, trx)
    return project
  })
}

/**
 * Saves the form. The number of places cannot go below those that are taken:
 * a smaller number would put somebody out without a word. When the dates
 * change, everybody who said yes or is asked right now gets an email.
 */
export async function updateProject(company: Company, id: number, data: ProjectData) {
  return db.transaction(async (trx) => {
    const project = await lockProject(id, trx)
    const { placed } = await countsOf(project, trx)
    if (data.places < placed) {
      throw new ProjectRefused(
        `${placed} ${placed === 1 ? 'place is' : 'places are'} taken. Take somebody out first, so that they are told.`,
        'places'
      )
    }
    const next = columns(data, company)
    const newDates = next.startsOn !== project.startsOn || next.endsOn !== project.endsOn
    const people = newDates
      ? await ProjectPerson.query({ client: trx })
          .where('project_id', id)
          .whereIn('status', ['placed', 'offered', 'waiting'])
          .orderBy('id')
      : []
    const late = people.filter(
      (person) => person.startsOn && next.endsOn && person.startsOn > next.endsOn
    )
    if (late.length) {
      throw new ProjectRefused(
        `${late.length} ${late.length === 1 ? 'person starts' : 'people start'} after that day.`,
        'endsOn'
      )
    }
    const isAnother =
      newDates ||
      next.title !== project.title ||
      next.description !== project.description ||
      next.client !== project.client
    await project.merge({ ...next, revision: project.revision + Number(isAnother) }).save()
    await setAdverts(project, data.adverts, trx)
    for (const person of people) {
      // Before the project starts nobody does.
      if (person.startsOn && person.startsOn <= next.startsOn) {
        person.startsOn = null
        await person.save()
      }
    }
    await tellPeople(
      people.map((person) => ({ person, news: 'new_dates' as const })),
      project,
      trx
    )
    return { project, told: people.length }
  })
}

export async function reopenProject(project: Project) {
  await project.merge({ closedAt: null }).save()
}

/** The same project without anybody in it. */
export async function copyProject(project: Project, actor: User) {
  return db.transaction(async (trx) => {
    const { companyId, title, description, client, places, startsOn, endsOn, skills } = project
    const copy = await Project.create(
      {
        companyId,
        createdById: actor.id,
        title,
        description,
        client,
        places,
        startsOn,
        endsOn,
        skills,
        revision: 1,
      },
      { client: trx }
    )
    await setAdverts(
      copy,
      project.adverts.map((job) => job.id),
      trx
    )
    await copySteps(project.id, copy.id, actor, trx)
    return copy
  })
}

/** Only while nobody was ever offered a place; after that it is a record. */
export async function deleteProject(id: number) {
  await db.transaction(async (trx) => {
    const project = await lockProject(id, trx)
    const person = await ProjectPerson.query({ client: trx }).where('project_id', id).first()
    if (person) {
      throw new ProjectRefused('Somebody was offered a place, so it stays. Close it instead.')
    }
    if (await hasAgreements(id, trx)) {
      throw new ProjectRefused('Somebody has signed a text for it, so it stays. Close it instead.')
    }
    await project.delete()
  })
}
