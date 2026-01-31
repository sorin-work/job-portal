import { BaseSeeder } from '@adonisjs/lucid/seeders'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Company from '#models/company'
import CompanyMember from '#models/company_member'
import Job from '#models/job'
import Tag from '#models/tag'
import { renderMarkdown } from '#domain/markdown'
import { slugify } from '#domain/slug'
import { demoCompanies, demoDescription, demoJobs } from '#database/demo/demo_data'

export const DEMO_PASSWORD = 'demo-password'

/**
 * Demo data for trying the app. Runs once: if demo@example.com exists, it
 * does nothing, so restarting the container keeps whatever was changed.
 */
export default class DemoSeeder extends BaseSeeder {
  async run() {
    if (await User.findBy('email', 'demo@example.com')) {
      return
    }

    await db.transaction(async (trx) => {
      const verified = DateTime.now().minus({ months: 2 })
      const account = (email: string, fullName: string, role: User['role']) =>
        User.create(
          { email, fullName, role, password: DEMO_PASSWORD, emailVerifiedAt: verified },
          { client: trx }
        )

      const demo = await account('demo@example.com', 'Dana Demo', 'employer')
      const colleague = await account('recruiter@example.com', 'Ravi Recruiter', 'employer')
      const employer = await account('employer@example.com', 'Erin Employer', 'employer')
      await account('candidate@example.com', 'Casey Candidate', 'candidate')
      await account('admin@example.com', 'Alex Admin', 'admin')

      const companies = new Map<string, Company>()
      for (const data of demoCompanies) {
        const company = await Company.create(
          {
            name: data.name,
            slug: slugify(data.name),
            website: data.website,
            location: data.location,
            about: data.about,
          },
          { client: trx }
        )
        companies.set(data.key, company)
      }

      const members: Array<[User, string, 'owner' | 'member']> = [
        [demo, 'harbour', 'owner'],
        [colleague, 'harbour', 'member'],
        [employer, 'tidewater', 'owner'],
      ]
      for (const [user, key, role] of members) {
        await CompanyMember.create(
          { userId: user.id, companyId: companies.get(key)!.id, role },
          { client: trx }
        )
      }
      // The other two companies get an owner each that nobody signs in as.
      for (const key of ['larch', 'fernway']) {
        const owner = await account(`owner-${key}@example.com`, `Owner of ${key}`, 'employer')
        await CompanyMember.create(
          { userId: owner.id, companyId: companies.get(key)!.id, role: 'owner' },
          { client: trx }
        )
      }

      for (const data of demoJobs) {
        const status = data.status ?? 'published'
        const publishedAt = status === 'draft' ? null : DateTime.now().minus({ days: data.daysAgo })
        const description = demoDescription(data)
        const tags = await Tag.findOrCreateMany(data.tags, trx)
        const job = await Job.create(
          {
            companyId: companies.get(data.company)!.id,
            createdById: data.company === 'harbour' ? demo.id : null,
            title: data.title,
            slug: slugify(data.title),
            description,
            descriptionHtml: renderMarkdown(description),
            location: data.location,
            remotePolicy: data.remotePolicy,
            employmentType: data.employmentType,
            seniority: data.seniority,
            salaryMin: data.salary?.[0] ?? null,
            salaryMax: data.salary?.[1] ?? null,
            salaryCurrency: data.salary?.[2] ?? null,
            salaryPeriod: data.salary?.[3] ?? null,
            tagsText: tags.map((tag) => tag.name).join(' '),
            status,
            advertDays: 30,
            publishedAt,
            expiresAt: publishedAt ? publishedAt.plus({ days: 30 }) : null,
            closedAt: status === 'closed' ? DateTime.now().minus({ days: 5 }) : null,
          },
          { client: trx }
        )
        await job.related('tags').sync(tags.map((tag) => tag.id))
      }
    })
  }
}
