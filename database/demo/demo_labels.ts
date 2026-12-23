import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import CompanyLabel from '#models/company_label'
import type User from '#models/user'
import { labelKey } from '#domain/labels'

/** Two labels; one of them is a list across adverts. */
export async function seedDemoLabels(
  companyId: number,
  by: User,
  client: TransactionClientContract
) {
  const applications = await Application.query({ client })
    .whereHas('job', (job) => job.where('company_id', companyId))
    .whereNot('status', 'withdrawn')
    .whereNull('anonymised_at')
    .orderBy('job_id')
    .orderBy('id')
  const byJob = new Map(applications.map((application) => [application.jobId, application]))
  const people: Array<[string, Application[]]> = [
    ['To call in spring', [...byJob.values()].slice(0, 3)],
    ['Knows our industry', applications.slice(0, 2)],
  ]
  for (const [name, labelled] of people) {
    const label = await CompanyLabel.create({ companyId, name, key: labelKey(name) }, { client })
    await client
      .table('labelled_people')
      .multiInsert(
        labelled.map(({ id }) => ({ label_id: label.id, application_id: id, added_by_id: by.id }))
      )
  }
}
