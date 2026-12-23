import type Talk from '#models/talk'
import { formatWhen } from '#domain/local_time'
import { TALK_PLACES } from '#domain/talk'
import { QueuedMail } from '#services/mail_queue'
import { isOnHold, talkQuery, viewOf, type TalkParty, type TalkView } from '#services/talk_facts'

/** The day before, to the applicant and the colleagues who take part. */
export default class TalkReminderNotification extends QueuedMail {
  readonly queueName = 'talk_reminder'
  subject: string

  constructor(
    private talk: Talk,
    private view: TalkView
  ) {
    super()
    this.subject = `Reminder: the talk about ${view.job}`
  }

  get userId() {
    return this.view.userId
  }

  toQueue() {
    const { id, booked } = this.talk
    return { talkId: id, party: this.view.party, startsAt: booked!.startsAt.toMillis() }
  }

  static async fromQueue(data: { talkId: number; party: TalkParty; startsAt: number }) {
    const talk = await talkQuery().where('id', data.talkId).first()
    if (!talk || talk.status !== 'booked' || isOnHold(talk.application)) return null
    // Moved since: this reminder is about a time that does not hold any more.
    if (talk.booked!.startsAt.toMillis() !== data.startsAt) return null
    if (data.startsAt <= Date.now()) return null
    const view = viewOf(talk, data.party)
    return view && new TalkReminderNotification(talk, view)
  }

  prepare() {
    const { talk, view } = this
    const booked = talk.booked!
    const data = {
      name: view.name,
      lines: [`This is a reminder of your talk with ${view.other} about ${view.job}.`],
      facts: [
        {
          label: 'When',
          value: formatWhen(booked.startsAt.toJSDate(), booked.endsAt.toJSDate(), view.zone),
        },
        {
          label: TALK_PLACES[talk.placeKind],
          value: talk.place,
          href: talk.placeKind === 'link' ? talk.place : null,
        },
        { label: 'For the company', value: view.people },
      ],
      after: ['If you cannot make it, please say so on the page of the talk.'],
      action: { label: 'See, move or cancel the talk', url: view.url },
    }
    this.message.to(view.to).htmlView('emails/talk', data).textView('emails/talk_text', data)
  }
}
