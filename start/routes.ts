/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleApply, throttleEmails, throttleLogin, throttleReport } from '#start/limiter'

const RegisterController = () => import('#controllers/auth/register_controller')
const SessionController = () => import('#controllers/auth/session_controller')
const PasswordResetController = () => import('#controllers/auth/password_reset_controller')
const EmailVerificationController = () => import('#controllers/auth/email_verification_controller')
const EmployerDashboardController = () => import('#controllers/employer/dashboard_controller')
const EmployerJobsController = () => import('#controllers/employer/jobs_controller')
const ApplicantsController = () => import('#controllers/employer/applicants_controller')
const ApplicantNotesController = () => import('#controllers/employer/applicant_notes_controller')
const ActivityController = () => import('#controllers/employer/activity_controller')
const CompanyController = () => import('#controllers/employer/company_controller')
const InvitationsController = () => import('#controllers/employer/invitations_controller')
const MembersController = () => import('#controllers/employer/members_controller')
const InvitationAcceptanceController = () => import('#controllers/invitation_acceptance_controller')

const JobsController = () => import('#controllers/jobs_controller')
const CompaniesController = () => import('#controllers/companies_controller')
const SitemapController = () => import('#controllers/sitemap_controller')
const HomeController = () => import('#controllers/home_controller')
const ProfileController = () => import('#controllers/candidate/profile_controller')
const CvDownloadsController = () => import('#controllers/cv_downloads_controller')
const CandidateApplicationsController = () =>
  import('#controllers/candidate/applications_controller')
const SavedJobsController = () => import('#controllers/candidate/saved_jobs_controller')
const AlertsController = () => import('#controllers/candidate/alerts_controller')
const AlertUnsubscribeController = () => import('#controllers/alert_unsubscribe_controller')
const ReportsController = () => import('#controllers/reports_controller')
const AdminReportsController = () => import('#controllers/admin/reports_controller')
const AdminJobsController = () => import('#controllers/admin/jobs_controller')
const AdminCompaniesController = () => import('#controllers/admin/companies_controller')
const AdminAuditController = () => import('#controllers/admin/audit_controller')
const AccountController = () => import('#controllers/account/account_controller')
const AdminUsersController = () => import('#controllers/admin/users_controller')
const HealthController = () => import('#controllers/health_controller')

router.get('/healthz', [HealthController, 'show'])
router.on('/privacy').renderInertia('privacy')
router.get('/sitemap.xml', [SitemapController, 'sitemap'])
router.get('/robots.txt', [SitemapController, 'robots'])

router.get('/', [HomeController, 'show']).as('home')
router.get('/jobs', [JobsController, 'index']).as('jobs.index')
router.get('/jobs/:ref', [JobsController, 'show']).as('jobs.show')
router.get('/companies/:slug', [CompaniesController, 'show']).as('companies.show')

router
  .group(() => {
    router.get('/register', [RegisterController, 'show']).as('register')
    router.post('/register', [RegisterController, 'store'])
    router.get('/login', [SessionController, 'create']).as('login')
    router.post('/login', [SessionController, 'store']).use(throttleLogin)
    router.get('/forgot-password', [PasswordResetController, 'create']).as('forgot_password')
    router.post('/forgot-password', [PasswordResetController, 'store']).use(throttleEmails)
    router.get('/reset-password/:token', [PasswordResetController, 'edit']).as('reset_password')
    router.post('/reset-password', [PasswordResetController, 'update'])
  })
  .use(middleware.guest())

router.post('/logout', [SessionController, 'destroy']).as('logout').use(middleware.auth())

router
  .group(() => {
    router.get('/account', [AccountController, 'show']).as('account')
    router.post('/account/password', [AccountController, 'changePassword']).use(throttleLogin)
    router.post('/account/delete', [AccountController, 'destroy']).use(throttleLogin)
  })
  .use(middleware.auth())

router
  .get('/verify-email/:id', [EmailVerificationController, 'verify'])
  .as('verify_email')
  .where('id', router.matchers.number())

router
  .group(() => {
    router.get('/verify-email', [EmailVerificationController, 'notice']).as('verify_notice')
    router.post('/verify-email/resend', [EmailVerificationController, 'resend']).use(throttleEmails)
  })
  .use(middleware.auth())

router
  .group(() => {
    router.get('/', [EmployerDashboardController, 'show']).as('employer.dashboard')
    router.get('/jobs', [EmployerJobsController, 'index']).as('employer.jobs')
    router.get('/jobs/new', [EmployerJobsController, 'create'])
    router.post('/jobs/preview', [EmployerJobsController, 'preview'])
    router
      .post('/jobs/:id/duplicate', [EmployerJobsController, 'duplicate'])
      .where('id', router.matchers.number())
    router.post('/jobs', [EmployerJobsController, 'store'])
    router
      .get('/jobs/:id/edit', [EmployerJobsController, 'edit'])
      .where('id', router.matchers.number())
    router
      .put('/jobs/:id', [EmployerJobsController, 'update'])
      .where('id', router.matchers.number())
    router
      .post('/jobs/:id/:action', [EmployerJobsController, 'transition'])
      .where('id', router.matchers.number())
      .where('action', /^(publish|close|reopen)$/)
    router
      .delete('/jobs/:id', [EmployerJobsController, 'destroy'])
      .where('id', router.matchers.number())
    router
      .get('/jobs/:id/applicants', [ApplicantsController, 'index'])
      .where('id', router.matchers.number())
    router
      .get('/jobs/:id/applicants.csv', [ApplicantsController, 'export'])
      .where('id', router.matchers.number())
    router
      .get('/applications/:id', [ApplicantsController, 'show'])
      .where('id', router.matchers.number())
    router
      .post('/applications/:id/status', [ApplicantsController, 'move'])
      .where('id', router.matchers.number())
    router
      .post('/applications/:id/notes', [ApplicantNotesController, 'store'])
      .where('id', router.matchers.number())
    router
      .delete('/applications/:id/notes/:noteId', [ApplicantNotesController, 'destroy'])
      .where('id', router.matchers.number())
    router
      .post('/applications/:id/rating', [ApplicantNotesController, 'rate'])
      .where('id', router.matchers.number())
    router.get('/activity', [ActivityController, 'index']).as('employer.activity')
    router.get('/company', [CompanyController, 'show']).as('employer.company')
    router.put('/company', [CompanyController, 'update'])
    router.post('/company/invitations', [InvitationsController, 'store'])
    router.delete('/company/invitations/:id', [InvitationsController, 'destroy'])
    router.post('/company/invitations/:id/resend', [InvitationsController, 'resend'])
    router.delete('/company/members/:id', [MembersController, 'destroy'])
    router.put('/company/members/:id/role', [MembersController, 'updateRole'])
    router.post('/company/leave', [MembersController, 'leave'])
  })
  .prefix('/employer')
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])

router.get('/invitations/:token', [InvitationAcceptanceController, 'show']).as('invitations.show')
router.post('/invitations/:token', [InvitationAcceptanceController, 'store'])

router
  .group(() => {
    router.get('/profile', [ProfileController, 'show']).as('profile')
    router.put('/profile', [ProfileController, 'update'])
    router.post('/profile/cv', [ProfileController, 'uploadCv'])
    router.delete('/profile/cv', [ProfileController, 'deleteCv'])
    router.get('/saved', [SavedJobsController, 'index']).as('saved')
    router.get('/alerts', [AlertsController, 'index']).as('alerts')
    router.post('/alerts', [AlertsController, 'store'])
    router.put('/alerts/:id', [AlertsController, 'update']).where('id', router.matchers.number())
    router
      .delete('/alerts/:id', [AlertsController, 'destroy'])
      .where('id', router.matchers.number())
    router.post('/jobs/:ref/save', [SavedJobsController, 'store'])
    router.delete('/jobs/:ref/save', [SavedJobsController, 'destroy'])
    router.get('/applications', [CandidateApplicationsController, 'index']).as('applications')
    router
      .get('/applications/:id', [CandidateApplicationsController, 'show'])
      .where('id', router.matchers.number())
    router
      .post('/applications/:id/withdraw', [CandidateApplicationsController, 'withdraw'])
      .where('id', router.matchers.number())
  })
  .use([middleware.auth(), middleware.candidate()])

router
  .group(() => {
    router.get('/jobs/:ref/apply', [CandidateApplicationsController, 'create']).as('jobs.apply')
    router.post('/jobs/:ref/apply', [CandidateApplicationsController, 'store']).use(throttleApply)
  })
  .use([middleware.auth(), middleware.verified(), middleware.candidate()])

router
  .get('/files/cv/:kind/:id', [CvDownloadsController, 'show'])
  .as('cv.download')
  .where('kind', /^(profile|application|contact)$/)
  .where('id', router.matchers.number())

router.get('/alerts/unsubscribe/:token', [AlertUnsubscribeController, 'show'])
router.post('/alerts/unsubscribe/:token', [AlertUnsubscribeController, 'destroy'])

router
  .post('/jobs/:ref/report', [ReportsController, 'store'])
  .as('jobs.report')
  .use([middleware.auth(), middleware.verified(), throttleReport])

router
  .group(() => {
    router.get('/', ({ response }) => response.redirect('/admin/reports'))
    router.get('/reports', [AdminReportsController, 'index']).as('admin.reports')
    router
      .post('/reports/:jobId/dismiss', [AdminReportsController, 'dismiss'])
      .where('jobId', router.matchers.number())
    router
      .post('/jobs/:id/hide', [AdminJobsController, 'hide'])
      .where('id', router.matchers.number())
    router
      .post('/jobs/:id/unhide', [AdminJobsController, 'unhide'])
      .where('id', router.matchers.number())
    router.get('/companies', [AdminCompaniesController, 'index']).as('admin.companies')
    router.get('/audit', [AdminAuditController, 'index']).as('admin.audit')
    router.get('/users', [AdminUsersController, 'index']).as('admin.users')
    router
      .post('/companies/:id/suspend', [AdminCompaniesController, 'suspend'])
      .where('id', router.matchers.number())
    router
      .post('/companies/:id/restore', [AdminCompaniesController, 'restore'])
      .where('id', router.matchers.number())
  })
  .prefix('/admin')
  .use([middleware.noIndex(), middleware.auth(), middleware.admin()])

import '#start/routes/llm'
import '#start/routes/profile'
import './routes/work_preferences.js'
import '#start/routes/identity'
import '#start/routes/matching'
import '#start/routes/advert_drafting'
import '#start/routes/interviews'
import '#start/routes/cv_import'
import '#start/routes/talent'
import '#start/routes/scorecards'
import '#start/routes/score_checks'
import '#start/routes/shortlist'
import '#start/routes/general_interviews'
import '#start/routes/skill_tests'
import '#start/routes/house'
import '#start/routes/background_jobs'
import '#start/routes/coding_exercises'
import '#start/routes/llm_usage'
import '#start/routes/spoken_interviews'
import '#start/routes/video_answers'
import '#start/routes/referrals'
import '#start/routes/hiring'
import '#start/routes/projects'
import '#start/routes/profile_sources'
import '#start/routes/public_api'
import '#start/routes/offers'
import '#start/routes/talks'
import '#start/routes/contractors'
import '#start/routes/semantic_matching'
import '#start/routes/payments'
import '#start/routes/practice_interviews'
import '#start/routes/embedded_jobs'
import '#start/routes/look_again'
import '#start/routes/interview_kits'
import '#start/routes/notifications'
import '#start/routes/billing'
import '#start/routes/adjustments'
import '#start/routes/rejections'
import '#start/routes/team_roles'
import '#start/routes/chat_webhooks'
import '#start/routes/advert_questions'
