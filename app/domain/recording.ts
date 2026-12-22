import type { MediaContainer, MediaFacts } from './media_file.js'
import { INTERVIEW_ANSWER_MAX } from './interview.js'

/**
 * Spoken answers in an interview: what may be recorded, and what happens to
 * it. A recording is a way to fill in the box, never an answer by itself.
 */

/** Three minutes are about 450 words. Someone with more to say records again. */
export const RECORDING_SECONDS_MAX = 180
/** A browser stops a moment late, and the server must not refuse that. */
export const RECORDING_SECONDS_SLACK = 5
/** Speech needs a tenth of this. Some browsers ignore what they are asked for. */
export const RECORDING_BYTES_MAX = 8 * 1024 * 1024
export const RECORDINGS_PER_QUESTION = 10
/** How often one recording is sent to a model that fails. */
export const RECORDING_TRIES = 5
/** A recording nobody came back to. The scheduler looks every few minutes. */
export const FORGOTTEN_AFTER_HOURS = 24

/** What the browser is asked for, in this order. All of these a server for speech accepts. */
export const RECORDING_TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']

export const AUDIO_CONTENT_TYPES: Record<MediaContainer, string> = {
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  mp4: 'audio/mp4',
}

/** Why a file is not taken, in words for the candidate, or null. */
export function recordingProblem(facts: MediaFacts | null): string | null {
  if (!facts || !facts.hasAudio) return 'This is not a sound recording this site can read.'
  if (facts.hasVideo) return 'Only sound is recorded here, and this file has a picture.'
  if (facts.seconds > RECORDING_SECONDS_MAX + RECORDING_SECONDS_SLACK) {
    return `Keep a recording under ${RECORDING_SECONDS_MAX / 60} minutes. You can make another one after it.`
  }
  return null
}

/**
 * - `waiting`: stored and not written down yet, or the try before was lost
 * - `running`: a model is at it
 * - `failed`: it did not work, and the sound is still there
 * - `done`: the text is there
 */
export type RecordingState = 'waiting' | 'running' | 'failed' | 'done'

/**
 * What stays of a recording once its question is not open any more. Only one
 * that the candidate agreed to keep, that was written down, and that has an
 * answer next to it: nobody should come across sound that was never sent.
 */
export function outlivesQuestion(facts: {
  keep: boolean
  transcribed: boolean
  answered: boolean
}): boolean {
  return facts.keep && facts.transcribed && facts.answered
}

/** The transcript goes below what is in the box; nothing typed is ever lost. */
export function addToAnswer(answer: string, transcript: string): { text: string; cut: boolean } {
  const added = transcript.trim()
  const before = answer.trimEnd()
  const text = before && added ? `${before}\n\n${added}` : before || added
  return text.length > INTERVIEW_ANSWER_MAX
    ? { text: text.slice(0, INTERVIEW_ANSWER_MAX), cut: true }
    : { text, cut: false }
}
