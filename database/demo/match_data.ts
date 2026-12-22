import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import Job from '#models/job'
import User from '#models/user'
import { makeSnapshot } from '#domain/profile'
import { addExperience, addSkill, loadStructuredProfile } from '#services/profile_service'
import { tagsWithRequirements } from '#services/match_service'

type Requirement = { tag: string; required: boolean; minYears?: number }

const must = (tag: string, minYears?: number): Requirement => ({ tag, required: true, minYears })
const nice = (tag: string): Requirement => ({ tag, required: false })

/** Adverts not named here keep unmarked tags, like those from before marks. */
const requirements: Record<string, Requirement[]> = {
  'Senior Backend Engineer (TypeScript)': [
    must('TypeScript', 5),
    must('PostgreSQL'),
    nice('Node.js'),
  ],
  'Data Engineer': [must('Python', 3), must('PostgreSQL'), nice('Airflow')],
  'Frontend Developer (React)': [must('React', 2), must('TypeScript'), nice('Accessibility')],
  'Site Reliability Engineer': [must('Kubernetes', 3), nice('Terraform'), nice('PostgreSQL')],
  'Full Stack Developer': [must('React'), must('Node.js', 3), nice('PostgreSQL')],
  'Mobile Developer (Kotlin)': [must('Kotlin', 3), must('Android')],
}

/**
 * Marks on the tags of some demo adverts, and a profile in the middle of the
 * field, so the applicants of the backend advert have something to sort.
 */
export async function seedDemoMatching(trx: TransactionClientContract) {
  for (const [title, asked] of Object.entries(requirements)) {
    const job = await Job.query({ client: trx }).where('title', title).preload('tags').firstOrFail()
    await job.related('tags').sync(tagsWithRequirements(job.tags, asked))
  }

  const priya = await User.query({ client: trx })
    .where('email', 'priya.nair@example.com')
    .firstOrFail()
  await addSkill(priya.id, { name: 'Java', level: 4, years: 6 }, trx)
  await addSkill(priya.id, { name: 'PostgreSQL', level: 3, years: 4 }, trx)
  await addSkill(priya.id, { name: 'TypeScript', level: 2, years: 2 }, trx)
  await addExperience(
    priya.id,
    {
      title: 'Backend engineer',
      company: 'Maasbank',
      location: 'Rotterdam',
      startMonth: DateTime.utc().minus({ months: 74 }).toFormat('yyyy-MM'),
      description: 'Payment services in Java, and lately the first ones in TypeScript.',
    },
    trx
  )
  const profileSnapshot = makeSnapshot(await loadStructuredProfile(priya.id, trx))
  const applications = await Application.query({ client: trx }).where('candidate_id', priya.id)
  for (const application of applications) {
    await application.merge({ profileSnapshot }).save()
  }
}
