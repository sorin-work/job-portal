import { LLM_DEFAULT_VOICE, audioUrl, type AudioPurpose } from '#domain/llm'
import { LlmFailed, LlmUnavailable } from '#services/llm/errors'
import { postForFile, postFormToModel } from '#services/llm/http'
import { currentStandIn, targetFor, withRetry } from '#services/llm/index'
import type { LlmContext, LlmTarget } from '#services/llm/types'

/**
 * Speech to text and text to speech, in the format OpenAI introduced and
 * local servers copied: `POST <address>/audio/transcriptions` with the file
 * in a form, and `POST <address>/audio/speech` with JSON. Like for chat, only
 * what every server understands is sent. The calls are counted like all others,
 * but without a cost: sound is not charged by the token.
 */

/** A thousand characters are a minute or so, and a WAV of that is 3 MB. */
const SPEECH_MAX_BYTES = 12 * 1024 * 1024

const CANNED_TRANSCRIPT =
  'This is a canned transcript, no model was asked. I built the booking service with two colleagues and ran it for three years.'

async function audioTarget(purpose: AudioPurpose, context: LlmContext): Promise<LlmTarget> {
  const target = await targetFor(purpose, context)
  if (!target) throw new LlmUnavailable()
  return target
}

const authorization = ({ apiKey }: LlmTarget): Record<string, string> =>
  apiKey ? { authorization: `Bearer ${apiKey}` } : {}

/**
 * What a recording says. Empty when the model heard no words, which is an
 * answer and not a failure. Throws LlmUnavailable or LlmFailed. Like every
 * call to a model it can take minutes: hold no lock meanwhile.
 */
export async function transcribe(
  recording: {
    bytes: Uint8Array
    /** The servers go by the ending, so it has to be the right one. */
    fileName: string
    contentType: string
  },
  context: LlmContext = {}
): Promise<{ text: string; model: string; connectionName: string }> {
  const target = await audioTarget('transcription', context)
  const text = await withRetry(target, 'transcription', { tries: 2, context }, async () => {
    const said = await listen(target, recording)
    return { result: said.trim(), numbers: { bytes: recording.bytes.byteLength } }
  })
  return { text, model: target.model, connectionName: target.name }
}

async function listen(
  target: LlmTarget,
  recording: { bytes: Uint8Array; fileName: string; contentType: string }
): Promise<string> {
  const standIn = currentStandIn()
  if (standIn) {
    if (!standIn.listen) throw new LlmFailed('setup')
    return standIn.listen(recording.fileName)
  }
  if (target.kind === 'fake') return CANNED_TRANSCRIPT

  const form = new FormData()
  form.append('model', target.model)
  form.append(
    'file',
    new Blob([Buffer.from(recording.bytes)], { type: recording.contentType }),
    recording.fileName
  )
  const body = await postFormToModel(audioUrl(target.baseUrl, 'transcription'), {
    headers: authorization(target),
    form,
    timeoutSeconds: target.timeoutSeconds,
    secret: target.apiKey,
    publicOnly: target.own,
  })
  if (typeof body.text !== 'string') {
    throw new LlmFailed('setup', {
      detail: 'The server answered, but without a text. Does this model write down speech?',
    })
  }
  return body.text
}

/** Reads a text aloud. An MP3, or whatever else the server prefers to send. */
export async function speak(text: string, context: LlmContext = {}): Promise<Buffer> {
  const target = await audioTarget('speech', context)
  return withRetry(target, 'speech', { tries: 2, context }, async () => {
    const sound = await say(target, text)
    return { result: sound, numbers: { characters: text.length, bytes: sound.length } }
  })
}

async function say(target: LlmTarget, text: string): Promise<Buffer> {
  const standIn = currentStandIn()
  if (standIn) {
    if (!standIn.speak) throw new LlmFailed('setup')
    return standIn.speak(text)
  }
  const sound = await postForFile(audioUrl(target.baseUrl, 'speech'), {
    headers: authorization(target),
    body: {
      model: target.model,
      input: text,
      voice: target.voice || LLM_DEFAULT_VOICE,
      response_format: 'mp3',
    },
    timeoutSeconds: target.timeoutSeconds,
    secret: target.apiKey,
    publicOnly: target.own,
    maxBytes: SPEECH_MAX_BYTES,
  })
  if (!looksLikeSound(sound)) {
    throw new LlmFailed('setup', {
      detail: 'The server answered, but not with sound. Does this model read aloud?',
    })
  }
  return sound
}

/** An MP3 with or without a title in front, a WAV, an Ogg or a FLAC. */
export function looksLikeSound(bytes: Uint8Array) {
  const start = Buffer.from(bytes.subarray(0, 4)).toString('latin1')
  return (
    start.startsWith('ID3') ||
    ['RIFF', 'OggS', 'fLaC'].includes(start) ||
    (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  )
}

/** A second of silence, to see whether a server takes recordings at all. */
function silence(): Buffer {
  const rate = 16_000
  const wav = Buffer.alloc(44 + rate * 2)
  wav.write('RIFF', 0, 'latin1')
  wav.writeUInt32LE(36 + rate * 2, 4)
  wav.write('WAVEfmt ', 8, 'latin1')
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36, 'latin1')
  wav.writeUInt32LE(rate * 2, 40)
  return wav
}

/** One try for the admin page. Throws LlmFailed. */
export async function testAudio(target: LlmTarget, purpose: AudioPurpose): Promise<string> {
  return withRetry(target, purpose, { tries: 1, context: {} }, async () => {
    if (purpose === 'speech') {
      const sound = await say(target, 'Hello.')
      return { result: `It read "Hello" aloud (${sound.length} bytes).` }
    }
    await listen(target, { bytes: silence(), fileName: 'silence.wav', contentType: 'audio/wav' })
    return { result: 'It listened to a second of silence.' }
  })
}
