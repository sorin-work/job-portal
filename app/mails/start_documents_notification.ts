import Project from '#models/project'
import ProjectDocument from '#models/project_document'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/**
 * To the team, when a document comes in and no other of the project waits
 * already. Not for each of them: forty people would be forty emails.
 */
export default class StartDocumentsNotification extends QueuedMail {
  readonly queueName = 'start_documents'
  subject: string

  constructor(
    private to: string[],
    private project: Project
  ) {
    super()
    this.subject = `Documents to check: ${project.title}`
  }

  toQueue() {
    return { projectId: this.project.id }
  }

  /** Null when somebody has looked at them in the meantime. */
  static async fromQueue({ projectId }: { projectId: number }) {
    const project = await Project.find(projectId)
    if (!project || project.state === 'over') return null
    const waiting = await ProjectDocument.query()
      .where('status', 'waiting')
      .whereHas('step', (step) => step.where('project_id', projectId))
      .first()
    if (!waiting) return null
    const team = await mailAddressesOf(project.companyId, 'applications', 'company', {
      needs: 'projects.manage',
    })
    return team.length ? new StartDocumentsNotification(team, project) : null
  }

  prepare() {
    const data = {
      project: this.project.title,
      url: absoluteUrl(`/employer/projects/${this.project.id}/start`),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/start_documents', data)
      .textView('emails/start_documents_text', data)
  }
}
