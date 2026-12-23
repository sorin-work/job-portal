import { timeFor } from './adjustments.js'
import type { MediaFacts } from './media_file.js'

/**
 * Two or three questions of a company, answered on video or in writing after
 * an application and watched when it suits the team. No model has a part in
 * this, and nothing here or elsewhere may analyse who is in a picture: no
 * faces, voices, emotions, looks or rooms, no transcript, score or thumbnail.
 */

export const VIDEO_QUESTIONS = { min: 2, max: 3 }
export const VIDEO_QUESTION_MAX = 300
/** Seconds planned for one answer; the choices of the form. */
export const VIDEO_SECONDS = [30, 60, 90, 120, 180] as const
export const VIDEO_SECONDS_DEFAULT = 120
/**
 * What is taken: double of what is planned, from everybody. The team sees how
 * long a video is, so asking for more time first would show who asked. This
 * way a longer one says nothing about anybody.
 */
export const longestVideo = (planned: number) => timeFor(planned, 'double')
/** A browser stops a moment late, and the server must not refuse that. */
export const VIDEO_SECONDS_SLACK = 5
/**
 * Six minutes are about 50 MB at what the page asks the browser for. Some
 * browsers write more than they are asked for.
 */
export const VIDEO_BYTES_MAX = 120 * 1024 * 1024
/**
 * A recording is sent in parts of this size, and only the last one is
 * shorter. nginx and others let 1 MB through without being told to.
 */
export const VIDEO_PART_BYTES = 1024 * 1024
/** How often one person may start to send a recording, for each question. */
export const VIDEO_TAKES_PER_QUESTION = 10
export const VIDEO_TEXT_MAX = 4000

/** How long an invitation can be taken up. */
export const VIDEO_INVITATION_DAYS = 14
/** Written into the row when the answers are sent, so that a promise stays one. */
export const VIDEO_KEEP_DAYS = 90
/** Half a recording waits this long for the rest of it. */
export const VIDEO_UPLOAD_HOURS = 24

/**
 * Which version of the explanation before the first recording a candidate
 * agreed to. Raise it when the page says something new about what happens to
 * a video; whoever has not sent anything is then asked again.
 */
export const VIDEO_TERMS = 1

/**
 * What the browser is asked to record, the first it can. H.264 in an MP4
 * plays everywhere. Firefox only writes WebM, and so does Chrome where the
 * system has no H.264; plain MP4 is last because Chrome then fills it with
 * VP9, which plays in fewer places than a WebM does.
 */
export const VIDEO_TYPES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1.42E01E,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
]
export const VIDEO_CONSTRAINTS = {
  audio: true,
  video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
}
export const VIDEO_BITS = { videoBitsPerSecond: 1_000_000, audioBitsPerSecond: 64_000 }

export const VIDEO_CONTENT_TYPES = { webm: 'video/webm', mp4: 'video/mp4' } as const
export type VideoContainer = keyof typeof VIDEO_CONTENT_TYPES

export type VideoQuestion = { prompt: string; seconds: number }

export const DEFAULT_VIDEO_QUESTIONS: VideoQuestion[] = [
  { prompt: 'What interests you about this job?', seconds: 60 },
  {
    prompt: 'Tell us about a piece of work you are proud of. What was your part in it?',
    seconds: VIDEO_SECONDS_DEFAULT,
  },
]

/** What the first bytes say a file is, or null for anything but these two. */
export function videoContainer(start: Uint8Array): VideoContainer | null {
  const text = String.fromCharCode(...start.subarray(0, 8))
  if (text.startsWith('\x1a\x45\xdf\xa3')) return 'webm'
  return text.slice(4) === 'ftyp' ? 'mp4' : null
}

/**
 * Why a recording is not taken, in words for the candidate, or null. One
 * without sound is fine: some people answer in sign language.
 */
export function videoProblem(facts: MediaFacts | null, limit: number): string | null {
  if (!facts || !facts.hasVideo || !(facts.container in VIDEO_CONTENT_TYPES)) {
    return 'This is not a video this site can read. Please record it again.'
  }
  if (facts.seconds > limit + VIDEO_SECONDS_SLACK) {
    return `This recording is longer than ${limit} seconds. Please make a shorter one.`
  }
  return null
}

/** How long the part has to be that starts at `received`; 0 once all is there. */
export function partLength(size: number, received: number) {
  return Math.max(0, Math.min(VIDEO_PART_BYTES, size - received))
}

/**
 * - `open`: answers can be recorded, written and sent
 * - `sent`: over; what was recorded can still be deleted
 * - `expired`: nothing was sent in time, the team can ask again
 * - `closed`: the application is withdrawn, rejected or filled
 * - `hold`: the company is suspended or the advert hidden by a moderator
 */
export type VideoRequestState = 'open' | 'sent' | 'expired' | 'closed' | 'hold'

export function videoRequestState(
  facts: { sent: boolean; applicationActive: boolean; onHold: boolean; expiresAt: Date },
  now: Date
): VideoRequestState {
  if (facts.sent) return 'sent'
  if (!facts.applicationActive) return 'closed'
  if (facts.expiresAt <= now) return 'expired'
  return facts.onHold ? 'hold' : 'open'
}

export const VIDEO_REFUSALS: Record<Exclude<VideoRequestState, 'open'>, string> = {
  sent: 'Your answers are sent already.',
  expired: 'The time for these questions has run out. The company can ask you again.',
  closed: 'This application is closed, so there is nothing left to answer.',
  hold: 'These questions are on hold. Please come back later.',
}

/** Which questions still need an answer before everything can be sent. */
export function unanswered(questions: number, answered: number[]): number[] {
  return Array.from({ length: questions }, (_, i) => i).filter((i) => !answered.includes(i))
}
