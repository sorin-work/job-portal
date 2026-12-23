import { isActive } from '#domain/pipeline'
import { QueuedMail } from '#services/mail_queue'
import { freeTimes, isOnHold, talkQuery, viewOf, type TalkView } from '#services/talk_facts'

/**
 * There are times to choose from. It lists none of them: they may be gone by
 * the time it is read, and the page shows them in the zone of the reader.
 */
export default class TalkInvitationNotification extends QueuedMail {
  readonly queueName = 'talk_invitation'
  subject: string

  constructor(
    private view: TalkView,
    private details: { talkId: number; minutes: number; more: boolean }
  ) {
    super()
    this.subject = details.more
      ? `More times for the talk about ${view.job}`
      : `Pick a time for a talk about ${view.job}`
  }

  get userId() {
    return this.view.userId
  }

  toQueue() {
    return { talkId: this.details.talkId, more: this.details.more }
  }

  static async fromQueue({ talkId, more }: { talkId: number; more: boolean }) {
    const talk = await talkQuery().where('id', talkId).first()
    if (!talk || talk.status !== 'open' || !isActive(talk.application.status)) return null
    if (isOnHold(talk.application)) return null
    const free = await freeTimes(talk)
    if (!free.length) return null
    const view = viewOf(talk, 'candidate')
    return view && new TalkInvitationNotification(view, { talkId, minutes: talk.minutes, more })
  }

  prepare() {
    const { name, other, job, url } = this.view
    const { minutes, more } = this.details
    const data = {
      name,
      lines: [
        more
          ? `${other} has offered more times for the talk about ${job}.`
          : `${other} would like to talk to you about ${job}, for ${minutes} minutes, and offers a few times.`,
        'Pick the one that suits you. The page shows them in your own time zone. If none fits, you can ask for others there.',
      ],
      facts: [],
      after: [],
      action: { label: 'See the times', url },
    }
    this.message.to(this.view.to).htmlView('emails/talk', data).textView('emails/talk_text', data)
  }
}
