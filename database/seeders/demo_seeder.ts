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
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import CandidateProfile from '#models/candidate_profile'
import Application from '#models/application'
import ApplicationStatusChange from '#models/application_status_change'
import ApplicationNote from '#models/application_note'
import ApplicationRating from '#models/application_rating'
import JobAlert from '#models/job_alert'
import JobReport from '#models/job_report'
import { storageRoot } from '#services/cv_storage'
import { seedDemoProfiles } from '#database/demo/profile_data'
import { seedDemoMatching } from '#database/demo/match_data'
import { seedDemoInterviews } from '#database/demo/demo_interviews'
import { seedDemoExercises } from '#database/demo/demo_exercises'
import { seedDemoCases } from '#database/demo/demo_cases'
import { demoCvLines } from '#database/demo/cv_data'
import { seedTalentPool } from '#database/demo/talent_data'
import { seedInvitation } from '#database/demo/invitation_data'
import { seedDemoScorecard } from '#database/demo/demo_scorecards'
import { seedDemoSignals } from '#database/demo/demo_signals'
import {
  demoApplications,
  demoCandidates,
  demoCompanies,
  demoCvPdf,
  demoDescription,
  demoJobs,
} from '#database/demo/demo_data'
import { seedWorkPreferences } from '#database/demo/work_preferences'
import { seedHouseAdvert } from '#database/demo/house_advert'
import { seedIdentityDemo } from '#database/demo/identity_demo'
import { seedGeneralInterviews } from '#database/demo/general_interviews'
import { seedSkillTests } from '#database/demo/skill_test_data'
import { seedDemoReferrals } from '#database/demo/demo_referrals'
import { seedDemoProject } from '#database/demo/demo_projects'
import { seedPublicApi } from '#database/demo/public_api'
import { seedDemoSources } from '#database/demo/demo_sources'
import { seedDemoVideoAnswers } from '#database/demo/demo_video_answers'
import { seedDemoHiring } from '#database/demo/demo_hiring'
import { seedDemoOffer } from '#database/demo/demo_offers'
import { seedDemoTalks } from '#database/demo/demo_talks'
import { seedDemoWork } from '#database/demo/demo_work'
import { seedMeaningConsents } from '#database/demo/meaning_data'
import { seedDemoInvoices } from '#database/demo/demo_invoices'
import { seedInterviewKit } from '#database/demo/demo_interview_kits'
import { seedDemoNotifications } from '#database/demo/demo_notifications'
import { seedDemoRejection } from '#database/demo/demo_rejections'
import { seedDemoTeam } from '#database/demo/team_data'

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
      const admin = await account('admin@example.com', 'Alex Admin', 'admin')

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

      const members: Array<[User, string, CompanyMember['role']]> = [
        [demo, 'harbour', 'owner'],
        [colleague, 'harbour', 'recruiter'],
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

      const jobsByTitle = new Map<string, Job>()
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
        jobsByTitle.set(data.title, job)
      }

      // Candidates with a profile and a CV file each.
      await mkdir(join(storageRoot(), 'cvs'), { recursive: true })
      const candidates = new Map<string, { user: User; cv: string }>()
      for (const data of demoCandidates) {
        const user = await account(data.email, data.name, 'candidate')
        const cv = `cvs/${randomUUID()}.pdf`
        const file = demoCvPdf(demoCvLines(data))
        await writeFile(join(storageRoot(), cv), file)
        await CandidateProfile.create(
          {
            userId: user.id,
            headline: data.headline,
            location: data.location,
            phone: data.phone,
            summary: `${data.headline}. Based in ${data.location}.`,
            cvPath: cv,
            cvName: `${data.name.replace(/\s+/g, '-')}-CV.pdf`,
            cvSize: file.length,
            cvUploadedAt: verified,
          },
          { client: trx }
        )
        candidates.set(data.email, { user, cv })
      }

      const team = [demo, colleague]
      for (const data of demoApplications) {
        const { user } = candidates.get(data.candidate)!
        const job = jobsByTitle.get(data.job)!
        const profile = demoCandidates.find((c) => c.email === data.candidate)!
        const cv = `cvs/${randomUUID()}.pdf`
        await writeFile(join(storageRoot(), cv), demoCvPdf(demoCvLines(profile)))
        let at = DateTime.now().minus({ days: data.daysAgo })
        const status = data.path.at(-1) ?? 'new'
        const application = await Application.create(
          {
            jobId: job.id,
            candidateId: user.id,
            candidateName: profile.name,
            candidateEmail: profile.email,
            candidatePhone: profile.phone,
            candidateHeadline: profile.headline,
            coverLetter: data.letter,
            cvPath: cv,
            cvName: `${profile.name.replace(/\s+/g, '-')}-CV.pdf`,
            status,
            withdrawnAt: status === 'withdrawn' ? at.plus({ hours: 20 }) : null,
            createdAt: at,
          },
          { client: trx }
        )
        await ApplicationStatusChange.create(
          {
            applicationId: application.id,
            fromStatus: null,
            toStatus: 'new',
            changedById: user.id,
            createdAt: at,
          },
          { client: trx }
        )
        let from: Application['status'] = 'new'
        for (const step of data.path) {
          at = at.plus({ hours: 6 })
          await ApplicationStatusChange.create(
            {
              applicationId: application.id,
              fromStatus: from,
              toStatus: step,
              changedById: step === 'withdrawn' ? user.id : demo.id,
              createdAt: at,
            },
            { client: trx }
          )
          from = step
        }
        for (const [index, body] of (data.notes ?? []).entries()) {
          await ApplicationNote.create(
            { applicationId: application.id, authorId: team[index % 2].id, body, createdAt: at },
            { client: trx }
          )
        }
        for (const [index, score] of (data.ratings ?? []).entries()) {
          await ApplicationRating.create(
            { applicationId: application.id, userId: team[index % 2].id, score },
            { client: trx }
          )
        }
      }

      // An application of someone who deleted their account since, as the
      // employer sees it.
      const gone = await Application.create(
        {
          jobId: jobsByTitle.get('Senior Backend Engineer (TypeScript)')!.id,
          candidateId: null,
          candidateName: 'Deleted candidate',
          status: 'rejected',
          anonymisedAt: DateTime.now().minus({ days: 1 }),
          createdAt: DateTime.now().minus({ days: 9 }),
        },
        { client: trx }
      )
      await ApplicationStatusChange.createMany(
        [
          { applicationId: gone.id, fromStatus: null, toStatus: 'new', createdAt: gone.createdAt },
          {
            applicationId: gone.id,
            fromStatus: 'new',
            toStatus: 'rejected',
            changedById: colleague.id,
            createdAt: gone.createdAt.plus({ days: 2 }),
          },
        ],
        { client: trx }
      )

      await seedDemoProfiles(trx)
      await seedDemoMatching(trx)
      await seedDemoInterviews(jobsByTitle.get('Senior Backend Engineer (TypeScript)')!, demo, trx)
      await seedDemoExercises(jobsByTitle.get('Senior Backend Engineer (TypeScript)')!, demo, trx)
      await seedDemoCases(
        {
          design: jobsByTitle.get('Product Designer')!,
          frontend: jobsByTitle.get('Frontend Developer (React)')!,
        },
        demo,
        trx
      )
      await seedTalentPool(trx)
      await seedInvitation(trx)
      await seedDemoScorecard(
        jobsByTitle.get('Senior Backend Engineer (TypeScript)')!,
        colleague,
        trx
      )
      await seedDemoSignals(jobsByTitle.get('Senior Backend Engineer (TypeScript)')!, trx)

      const casey = candidates.get('candidate@example.com')!.user
      await casey
        .related('savedJobs')
        .attach([jobsByTitle.get('Site Reliability Engineer')!.id], trx)
      await JobAlert.create(
        {
          userId: casey.id,
          name: '“typescript”, remote',
          query: 'q=typescript&remote=remote',
          frequency: 'daily',
        },
        { client: trx }
      )
      await JobReport.create(
        {
          jobId: jobsByTitle.get('Delivery Driver')!.id,
          reporterId: casey.id,
          reason: 'misleading',
          details: 'The advert says electric vans, but the photos on their site show diesel ones.',
          status: 'open',
        },
        { client: trx }
      )

      await seedWorkPreferences(trx)
      await seedIdentityDemo(trx)
      await seedGeneralInterviews(trx)
      await seedSkillTests(trx)
      await seedHouseAdvert(admin, trx)
      const backend = jobsByTitle.get('Senior Backend Engineer (TypeScript)')!
      await seedDemoVideoAnswers(backend, demo, trx)
      await seedDemoReferrals(trx)
      await seedDemoHiring(demo, trx)
      await seedDemoSources(demo, trx)
      await seedDemoProject(backend, demo, trx)
      await seedPublicApi(trx)
      await seedDemoOffer(jobsByTitle.get('Data Engineer')!, demo, trx)
      await seedDemoTalks(backend, demo, trx)
      await seedDemoWork(backend.companyId, casey, demo, trx)
      await seedMeaningConsents(trx)
      await seedDemoInvoices(casey, trx)
      await seedInterviewKit(backend, colleague, trx)
      await seedDemoNotifications(casey, demo, backend.companyId, trx)
      await seedDemoRejection(trx)
      await seedDemoTeam(
        backend,
        {
          manager: await account('manager@example.com', 'Mira Manager', 'employer'),
          interviewer: await account('interviewer@example.com', 'Ivo Interviewer', 'employer'),
        },
        trx
      )
    })
  }
}
