import type Interview from '#models/interview'
import type InterviewRecording from '#models/interview_recording'
import { mediaUrl } from '#services/media_links'
import {
  keptRecordings,
  mayAskForSpeech,
  mayRecord,
  recordingsFor,
  recordingsForTeam,
  stateOf,
} from '#services/recording_service'

/** What the open question offers besides typing, and what was recorded for it. */
export async function voiceForCandidate(interview: Interview, position: number) {
  const recordings = await recordingsFor(interview, position)
  return {
    canRecord: await mayRecord(interview),
    hasVoice: await mayAskForSpeech(interview),
    recordings: recordings
      // A deleted one leaves its row until the answer is sent.
      .filter((recording) => recording.fileKey !== null || recording.transcript !== null)
      .map((recording) => ({
        id: recording.id,
        state: stateOf(recording),
        problem: recording.problem,
        text: recording.transcript,
        seconds: recording.seconds,
        url: recording.keep && recording.fileKey ? mediaUrl('recording', recording.id) : null,
      })),
  }
}

/** By question, which is all a list of players needs to say. */
function players(interview: Interview, recordings: InterviewRecording[]) {
  return recordings.map((recording) => ({
    id: recording.id,
    question:
      interview.messages.find((message) => message.position === recording.position)?.body ?? '',
    seconds: recording.seconds,
    url: mediaUrl('recording', recording.id),
  }))
}

/** What the candidate agreed to keep, to hear it again or to delete it. */
export async function recordingsForCandidate(interview: Interview) {
  return players(interview, await keptRecordings(interview))
}

/**
 * The same for the team, once the interview is over. Nothing here says which
 * answers were spoken without a recording, or that a text was corrected.
 */
export async function recordingsForEmployer(applicationId: number) {
  const found = await recordingsForTeam(applicationId)
  return found ? players(found.interview, found.recordings) : []
}
