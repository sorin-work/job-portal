import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import User from '#models/user'
import { calendarFile } from '#domain/calendar_file'
import { companyWithClient } from '#domain/house'
import { formatWhen } from '#domain/local_time'
import type { TalkEnd } from '#domain/talk'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'
import { organizer, talkQuery, type TalkParty } from '#services/talk_facts'

/**
 * Why a time does not hold any more. Next to the ways a talk can end:
 * - `moved`: the team gave the time up and offers others
 * - `removed`: the talk stands, this colleague does not take part any more
 * - `deleted`: the candidate deleted their account
 */
export type CancelReason = TalkEnd | 'moved' | 'removed' | 'deleted'

/**
 * Everything the email needs but names and addresses. The talk itself can be
 * gone or at another time by the time it is sent.
 */
export type Cancellation = {
  talkId: number
  applicationId: number
  uid: string
  revision: number
  /** The time that was booked, or null if there was none yet. */
  time: { from: string; to: string; stamp: string } | null
  zone: string
  why: CancelReason
  /** `company`: everybody who gets mail about interviews. */
  party: TalkParty | 'company'
}

type Receiver = { to: string[]; name: string; userId: number | null; other: string; job: string }

/** The time is off. Takes the entry out of the calendar, if there is one. */
export default class TalkCancelledNotification extends QueuedMail {
  readonly queueName = 'talk_cancelled'
  subject: string

  private constructor(
    private receiver: Receiver,
    private data: Cancellation
  ) {
    super()
    const { job } = receiver
    this.subject =
      data.party === 'candidate' && data.why === 'moved'
        ? `Please pick another time for the talk about ${job}`
        : data.why === 'removed'
          ? `You do not take part in the talk about ${job} any more`
          : `The talk about ${job} is cancelled`
  }

  /** Null when there is nobody to tell. */
  static async make(data: Cancellation, trx?: TransactionClientContract) {
    const options = trx ? { client: trx } : undefined
    const application = await Application.query(options)
      .where('id', data.applicationId)
      .preload('job', (q) => q.preload('company'))
      .first()
    if (!application) return null
    const { job } = application
    const gone = data.why === 'deleted' || application.anonymisedAt !== null
    const about = { job: job.title, other: gone ? 'an applicant' : application.candidateName }
    let receiver: Receiver
    if (data.party === 'candidate') {
      if (!application.candidateEmail) return null
      receiver = {
        ...about,
        to: [application.candidateEmail],
        name: application.candidateName,
        userId: application.candidateId,
        other: companyWithClient(job.company.name, job.client),
      }
    } else if (data.party === 'company') {
      const to = await mailAddressesOf(
        job.companyId,
        'interviews',
        { applicationId: application.id },
        { trx }
      )
      if (!to.length) return null
      receiver = { ...about, to, name: job.company.name, userId: null }
    } else {
      const person = await User.find(data.party, options)
      if (!person) return null
      receiver = { ...about, to: [person.email], name: person.fullName, userId: person.id }
    }
    return new TalkCancelledNotification(receiver, data)
  }

  get userId() {
    return this.receiver.userId
  }

  toQueue() {
    return this.data
  }

  static async fromQueue(data: Cancellation) {
    if (data.why !== 'deleted') {
      const talk = await talkQuery().where('id', data.talkId).first()
      if (!talk) return null
      // Booked again, or back in the talk: the email about that is on its way
      // and changes the same entry.
      if (data.why === 'removed') {
        if (talk.people.some((person) => person.id === data.party)) return null
      } else if (talk.revision !== data.revision) return null
    }
    return this.make(data)
  }

  prepare() {
    const { receiver, data } = this
    const { other, job } = receiver
    const candidate = data.party === 'candidate'
    const when = data.time
      ? formatWhen(new Date(data.time.from), new Date(data.time.to), data.zone)
      : null
    const talk = `the talk with ${other} about ${job}`
    const opening: Record<CancelReason, string> = candidate
      ? {
          candidate: `You cancelled ${talk}.`,
          team: `${other} cancelled the talk with you about ${job}.`,
          closed: `Because your application is closed, ${talk} does not take place.`,
          left: `${upper(talk)} cannot take place at this time: whoever was to take part is not available any more. The company knows, and can offer you new times.`,
          moved: `${other} cannot keep the time of the talk about ${job} and offers you others. Please pick one.`,
          removed: '',
          deleted: '',
        }
      : {
          candidate: `${other} cancelled the talk about ${job}. If there is a note, it is on the application.`,
          team: `${upper(talk)} was cancelled by somebody on your team.`,
          closed: `The application is closed, so ${talk} does not take place.`,
          left: `${upper(talk)} is cancelled, because nobody who was to take part works for you any more. ${other} has been told. You can offer new times.`,
          moved: `The time of ${talk} was given up, and other times are on offer. You get an email when one is picked.`,
          removed: `Somebody on your team changed who takes part in ${talk}. You do not any more.`,
          deleted: `${upper(talk)} does not take place: the applicant is not available any more.`,
        }
    const url = absoluteUrl(
      candidate ? `/talks/${data.talkId}` : `/employer/applications/${data.applicationId}/talk`
    )
    const view = {
      name: receiver.name,
      lines: [opening[data.why]],
      facts: when ? [{ label: 'It was booked for', value: when, href: null }] : [],
      after:
        when && data.party !== 'company'
          ? ['The attached file takes it out of your calendar.']
          : [],
      action: {
        label: candidate ? (data.why === 'moved' ? 'See the times' : 'See the talk') : 'Open it',
        url,
      },
    }
    this.message.to(receiver.to[0]).htmlView('emails/talk', view).textView('emails/talk_text', view)
    if (receiver.to.length > 1) this.message.bcc(receiver.to.slice(1))
    if (data.time && data.party !== 'company') {
      this.message.icalEvent(
        calendarFile({
          method: 'CANCEL',
          uid: data.uid,
          sequence: data.revision - 1,
          stamp: new Date(data.time.stamp),
          from: new Date(data.time.from),
          to: new Date(data.time.to),
          summary: `Cancelled: talk with ${other}: ${job}`,
          organizer: organizer(),
          attendee: { name: receiver.name, email: receiver.to[0] },
        }),
        { method: 'CANCEL', filename: 'talk.ics' }
      )
    }
  }
}

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
