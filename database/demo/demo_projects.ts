import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import type Job from '#models/job'
import Project from '#models/project'
import ProjectEvent from '#models/project_event'
import ProjectPerson from '#models/project_person'
import type User from '#models/user'
import { calendarDate } from '#domain/availability'
import { PROJECT_LIMITS, addDays, endOfDay, projectSkills } from '#domain/projects'

/**
 * A project of two places: one is taken, one is offered to
 * candidate@example.com, who can say yes or no.
 */
export async function seedDemoProject(
  job: Job,
  offeredBy: User,
  client: TransactionClientContract
) {
  const today = calendarDate()
  const project = await Project.create(
    {
      companyId: job.companyId,
      createdById: offeredBy.id,
      title: 'Forecasts for a second port',
      description:
        'Eight weeks in which we bring our forecasts to the port of Antwerp. You work with two of us on the import of their data and on the queries behind it.\n\nThree or four days a week, two of them in Rotterdam. We pay by the day and agree on the rate before you start.',
      places: 2,
      startsOn: addDays(today, 30),
      endsOn: addDays(today, 86),
      skills: projectSkills(
        ['TypeScript', 'PostgreSQL'],
        [{ tag: 'PostgreSQL', required: true, minYears: 2 }]
      ),
      revision: 1,
    },
    { client }
  )
  await project.related('adverts').attach([job.id], client)

  for (const [email, status] of [
    ['tom.okafor@example.com', 'placed'],
    ['candidate@example.com', 'offered'],
  ] as const) {
    const application = await Application.query({ client })
      .where('job_id', job.id)
      .where('candidate_email', email)
      .firstOrFail()
    const person = await ProjectPerson.create(
      {
        projectId: project.id,
        candidateId: application.candidateId!,
        applicationId: application.id,
        status,
        offers: 1,
        unanswered: 0,
        expiresAt: DateTime.fromJSDate(endOfDay(addDays(today, PROJECT_LIMITS.answerDays))),
        offeredById: offeredBy.id,
      },
      { client }
    )
    await ProjectEvent.create(
      { projectId: project.id, personId: person.id, actorId: offeredBy.id, kind: 'offered' },
      { client }
    )
    if (status === 'placed') {
      await ProjectEvent.create(
        { projectId: project.id, personId: person.id, kind: 'placed' },
        { client }
      )
    }
  }
}
