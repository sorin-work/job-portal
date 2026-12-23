import type Talk from '#models/talk'
import { formatWhen } from '#domain/local_time'
import { TALK_PLACES } from '#domain/talk'
import { QueuedMail } from '#services/mail_queue'
import { requestFile, talkQuery, viewOf, type TalkParty, type TalkView } from '#services/talk_facts'

/** What happened: booked, another time, or another place or other people. */
export type TalkChange = 'booked' | 'moved' | 'changed'

/**
 * To the applicant and to every colleague who takes part, one email each,
 * with the calendar file. A program that knows the talk already changes its
 * entry.
 */
export default class TalkBookedNotification extends QueuedMail {
  readonly queueName = 'talk_booked'
  subject: string

  constructor(
    private talk: Talk,
    private view: TalkView,
    private change: TalkChange
  ) {
    super()
    const words = { booked: 'is booked', moved: 'has a new time', changed: 'has changed' }
    this.subject = `The talk about ${view.job} ${words[change]}`
  }

  get userId() {
    return this.view.userId
  }

  toQueue() {
    const { id, revision } = this.talk
    return { talkId: id, revision, party: this.view.party, change: this.change }
  }

  static async fromQueue(data: {
    talkId: number
    revision: number
    party: TalkParty
    change: TalkChange
  }) {
    const talk = await talkQuery().where('id', data.talkId).first()
    // Changed again since: then the next email says how it is now.
    if (!talk || talk.status !== 'booked' || talk.revision !== data.revision) return null
    if (talk.booked!.endsAt.toMillis() <= Date.now()) return null
    const view = viewOf(talk, data.party)
    return view && new TalkBookedNotification(talk, view, data.change)
  }

  prepare() {
    const { talk, view } = this
    const booked = talk.booked!
    const when = formatWhen(booked.startsAt.toJSDate(), booked.endsAt.toJSDate(), view.zone)
    const opening = {
      booked: `Your talk with ${view.other} about ${view.job} is booked.`,
      moved: `Your talk with ${view.other} about ${view.job} was moved to another time.`,
      changed: `Something has changed about your talk with ${view.other} about ${view.job}. This is how it is now.`,
    }
    const data = {
      name: view.name,
      lines: [opening[this.change]],
      facts: [
        { label: 'When', value: when },
        {
          label: TALK_PLACES[talk.placeKind],
          value: talk.place,
          href: talk.placeKind === 'link' ? talk.place : null,
        },
        { label: 'For the company', value: view.people },
      ],
      after: [
        'The attached file puts it into your calendar. To move or cancel the talk, use the link below: declining it in the calendar tells nobody.',
      ],
      action: { label: 'See, move or cancel the talk', url: view.url },
    }
    this.message
      .to(view.to)
      .htmlView('emails/talk', data)
      .textView('emails/talk_text', data)
      .icalEvent(requestFile(talk, view), { method: 'REQUEST', filename: 'talk.ics' })
  }
}
