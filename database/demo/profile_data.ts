import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import User from '#models/user'
import Application from '#models/application'
import { makeSnapshot, type SkillLevel } from '#domain/profile'
import { demoCandidates } from '#database/demo/demo_data'
import {
  addEducation,
  addExperience,
  addSkill,
  loadStructuredProfile,
} from '#services/profile_service'

type DemoProfile = {
  skills: Array<[name: string, level: SkillLevel, years: number]>
  /** Start and end as months before today, so the demo does not age. */
  jobs: Array<{
    title: string
    company: string
    location: string
    from: number
    to: number | null
    description: string
  }>
  school: { school: string; degree: string; field: string; startYear: number; endYear: number }
}

const profiles: Partial<Record<(typeof demoCandidates)[number]['email'], DemoProfile>> = {
  'candidate@example.com': {
    skills: [
      ['TypeScript', 4, 6],
      ['PostgreSQL', 3, 6],
      ['Node.js', 4, 6],
      ['React', 2, 2],
    ],
    jobs: [
      {
        title: 'Backend developer',
        company: 'Meridian Bikes',
        location: 'Utrecht',
        from: 50,
        to: null,
        description: 'The booking API and its database. Cut the slowest report from 40 s to 2 s.',
      },
      {
        title: 'Junior developer',
        company: 'Blauwe Brug Software',
        location: 'Amersfoort',
        from: 76,
        to: 50,
        description: 'Internal tools in TypeScript, and a lot of code review.',
      },
    ],
    school: {
      school: 'Hogeschool Utrecht',
      degree: 'Bachelor',
      field: 'Software engineering',
      startYear: 2015,
      endYear: 2019,
    },
  },
  'mira.ionescu@example.com': {
    skills: [
      ['Python', 4, 7],
      ['Airflow', 3, 4],
      ['SQL', 4, 8],
    ],
    jobs: [
      {
        title: 'Data engineer',
        company: 'Carpat Retail',
        location: 'Bucharest',
        from: 58,
        to: null,
        description: 'Runs the nightly pipelines and answers when they do not.',
      },
    ],
    school: {
      school: 'University of Bucharest',
      degree: 'Master',
      field: 'Computer science',
      startYear: 2012,
      endYear: 2017,
    },
  },
  'tom.okafor@example.com': {
    skills: [
      ['Node.js', 4, 8],
      ['Go', 3, 3],
      ['RabbitMQ', 3, 5],
    ],
    jobs: [
      {
        title: 'Senior engineer',
        company: 'Quayside Freight',
        location: 'London',
        from: 40,
        to: null,
        description: 'Tracking API and the queues behind it.',
      },
      // Overlaps with the job above; the total counts those months once.
      {
        title: 'Freelance developer',
        company: 'Self-employed',
        location: 'London',
        from: 95,
        to: 36,
        description: 'Websites and small APIs for charities.',
      },
    ],
    school: {
      school: 'University of Leeds',
      degree: 'BSc',
      field: 'Physics',
      startYear: 2010,
      endYear: 2013,
    },
  },
}

/**
 * Fills in the structured profile of some demo candidates and puts a copy on
 * their applications. The others stay without, as they would be for people
 * who signed up before profiles had this.
 */
export async function seedDemoProfiles(trx: TransactionClientContract) {
  const month = (ago: number) => DateTime.utc().minus({ months: ago }).toFormat('yyyy-MM')

  for (const [email, data] of Object.entries(profiles)) {
    const user = await User.query({ client: trx }).where('email', email).firstOrFail()
    for (const [name, level, years] of data.skills) {
      await addSkill(user.id, { name, level, years }, trx)
    }
    for (const { from, to, ...job } of data.jobs) {
      const endMonth = to === null ? null : month(to)
      await addExperience(user.id, { ...job, startMonth: month(from), endMonth }, trx)
    }
    await addEducation(user.id, data.school, trx)

    const profileSnapshot = makeSnapshot(await loadStructuredProfile(user.id, trx))
    const applications = await Application.query({ client: trx }).where('candidate_id', user.id)
    for (const application of applications) {
      await application.merge({ profileSnapshot }).save()
    }
  }
}
