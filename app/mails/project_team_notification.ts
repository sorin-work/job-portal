import Project from '#models/project'
import { openPlaces } from '#domain/projects'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'
import { countsOf } from '#services/project_places'

export type TeamNews = 'full' | 'place_open'

/**
 * To the team, when the last place is taken and when somebody gives one up.
 * Not for every answer: forty people would be forty emails.
 */
export default class ProjectTeamNotification extends QueuedMail {
  readonly queueName = 'project_team'
  subject: string

  constructor(
    private to: string[],
    private project: Project,
    private news: TeamNews
  ) {
    super()
    this.subject =
      news === 'full'
        ? `All places are taken: ${project.title}`
        : `A place has opened: ${project.title}`
  }

  toQueue() {
    return { projectId: this.project.id, news: this.news }
  }

  static async fromQueue({ projectId, news }: { projectId: number; news: TeamNews }) {
    const project = await Project.find(projectId)
    if (project?.state !== 'open') return null
    const isFull = openPlaces(await countsOf(project)) === 0
    if (isFull !== (news === 'full')) return null
    const team = await mailAddressesOf(project.companyId, 'applications', 'company', {
      needs: 'projects.manage',
    })
    return team.length ? new ProjectTeamNotification(team, project, news) : null
  }

  prepare() {
    const data = {
      project: this.project.title,
      isFull: this.news === 'full',
      url: absoluteUrl(`/employer/projects/${this.project.id}`),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/project_team', data)
      .textView('emails/project_team_text', data)
  }
}
