import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import ApplicationStatusChange from '#models/application_status_change'
import Engagement from '#models/engagement'
import EngagementRate from '#models/engagement_rate'
import Job from '#models/job'
import Timesheet from '#models/timesheet'
import TimesheetDay from '#models/timesheet_day'
import type User from '#models/user'
import { renderMarkdown } from '#domain/markdown'
import { slugify } from '#domain/slug'
import { amountOf } from '#domain/hourly_pay'
import { addDays, localTime, mondayOf } from '#domain/weeks'

const TITLE = 'Documentation Writer'
const DESCRIPTION = `We need somebody who writes the handbook for our customers: what each report means, and what to do when a number looks wrong.

About two days a week for a few months, as a contractor, from wherever you like.`

/** Minutes and notes from Monday on. */
const WEEKS: Array<Array<[number, string]>> = [
  [
    [420, 'Read the old handbook, list of what is missing'],
    [390, 'Interviews with support'],
    [0, ''],
    [450, 'First draft: importing data'],
  ],
  [
    [480, 'Draft: reports'],
    [435, 'Draft: reports, screenshots'],
  ],
  [
    [465, 'Review with Ravi, corrections'],
    [480, 'Draft: alerts'],
    [0, ''],
    [240, 'Draft: alerts'],
    [105, 'Call with support'],
  ],
]

/**
 * candidate@example.com works for the company of demo@example.com by the hour:
 * two weeks are approved, and last week waits, a little above the limit.
 */
export async function seedDemoWork(
  companyId: number,
  contractor: User,
  approver: User,
  client: TransactionClientContract
) {
  const firstMonday = addDays(mondayOf(localTime('UTC').day), -7 * WEEKS.length)
  const start = DateTime.fromISO(firstMonday, { zone: 'utc' })
  const applied = start.minus({ days: 20 })
  const job = await Job.create(
    {
      companyId,
      createdById: approver.id,
      title: TITLE,
      slug: slugify(TITLE),
      description: DESCRIPTION,
      descriptionHtml: renderMarkdown(DESCRIPTION),
      location: null,
      remotePolicy: 'remote',
      employmentType: 'contract',
      seniority: 'mid',
      salaryMin: 40,
      salaryMax: 50,
      salaryCurrency: 'EUR',
      salaryPeriod: 'hour',
      tagsText: '',
      status: 'closed',
      advertDays: 30,
      publishedAt: applied.minus({ days: 3 }),
      expiresAt: applied.plus({ days: 27 }),
      closedAt: start.minus({ days: 5 }),
    },
    { client }
  )
  const application = await Application.create(
    {
      jobId: job.id,
      candidateId: contractor.id,
      candidateName: contractor.fullName,
      candidateEmail: contractor.email,
      coverLetter: 'I write code for a living and handbooks because I like them.',
      status: 'hired',
      createdAt: applied,
    },
    { client }
  )
  const path = ['new', 'interview', 'offer', 'hired'] as const
  await ApplicationStatusChange.createMany(
    path.map((toStatus, index) => ({
      applicationId: application.id,
      fromStatus: index ? path[index - 1] : null,
      toStatus,
      changedById: index ? approver.id : contractor.id,
      createdAt: applied.plus({ days: index * 4 }),
    })),
    { client }
  )

  const limit = 20 * 60
  const rate = 4250
  const engagement = await Engagement.create(
    {
      companyId,
      applicationId: application.id,
      contractorId: contractor.id,
      title: TITLE,
      currency: 'EUR',
      weeklyLimitMinutes: limit,
      startsOn: firstMonday,
      endsOn: null,
      timeZone: 'Europe/Berlin',
      createdById: approver.id,
    },
    { client }
  )
  await EngagementRate.create(
    { engagementId: engagement.id, startsOn: firstMonday, rate, createdById: approver.id },
    { client }
  )
  for (const [index, days] of WEEKS.entries()) {
    const monday = addDays(firstMonday, index * 7)
    const approved = index < WEEKS.length - 1
    const worked = days
      .map(([minutes, note], day) => ({ day: addDays(monday, day), minutes, note }))
      .filter(({ minutes }) => minutes > 0)
    const submittedAt = DateTime.fromISO(monday, { zone: 'utc' }).plus({ days: 4, hours: 15 })
    const sheet = await Timesheet.create(
      {
        engagementId: engagement.id,
        weekStartsOn: monday,
        correction: 0,
        status: approved ? 'approved' : 'submitted',
        version: 1,
        minutes: worked.reduce((sum, { minutes }) => sum + minutes, 0),
        amount: approved ? amountOf(worked.map(({ minutes }) => ({ minutes, rate }))) : null,
        weeklyLimitMinutes: approved ? limit : null,
        submittedAt,
        announcedAt: submittedAt.plus({ hours: 1 }),
        approvedAt: approved ? submittedAt.plus({ days: 3 }) : null,
        approvedById: approved ? approver.id : null,
      },
      { client }
    )
    await TimesheetDay.createMany(
      worked.map((day) => ({ ...day, timesheetId: sheet.id, rate: approved ? rate : null })),
      { client }
    )
  }
}
