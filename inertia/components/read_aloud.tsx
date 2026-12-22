import { useEffect, useRef, useState } from 'react'
import { Button } from '~/components/ui'
import { PostFailed, postForFile } from '~/lib/post_json'

/**
 * A voice that is on this computer. Some browsers also offer voices that send
 * the text to their maker; those are left out, because nobody was told.
 */
function localVoice(): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null
  const voices = speechSynthesis.getVoices().filter((voice) => voice.localService)
  const language = navigator.language.slice(0, 2)
  return (
    voices.find((voice) => voice.default && voice.lang.startsWith(language)) ??
    voices.find((voice) => voice.lang.startsWith(language)) ??
    voices.find((voice) => voice.default) ??
    voices[0] ??
    null
  )
}

function useLocalVoice() {
  const [voice, setVoice] = useState(localVoice)
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') return
    // Most browsers load the list after the page.
    const look = () => setVoice(localVoice())
    look()
    speechSynthesis.addEventListener('voiceschanged', look)
    return () => speechSynthesis.removeEventListener('voiceschanged', look)
  }, [])
  return voice
}

/**
 * Reads a text aloud: with the model behind `url` when there is one, and
 * otherwise, or when that fails, with a voice of the browser. Decoding the
 * sound here instead of playing a file keeps `blob:` out of the content
 * security policy.
 */
export default function ReadAloud(props: {
  text: string
  /** Asks the server for the sound; null without a model for speech. */
  request: { url: string; body: unknown } | null
  /** Quiet while the microphone is open. */
  silenced: boolean
}) {
  const { text, request, silenced } = props
  const voice = useLocalVoice()
  const [state, setState] = useState<'quiet' | 'loading' | 'speaking'>('quiet')
  const [problem, setProblem] = useState<string | null>(null)
  const context = useRef<AudioContext | null>(null)
  const sound = useRef<AudioBuffer | null>(null)
  const source = useRef<AudioBufferSourceNode | null>(null)
  const waiting = useRef<AbortController | null>(null)

  function stop() {
    waiting.current?.abort()
    if (source.current) {
      source.current.onended = null
      source.current.stop()
      source.current = null
    }
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
    setState('quiet')
  }

  useEffect(() => {
    if (silenced) stop()
  }, [silenced])
  useEffect(
    () => () => {
      stop()
      void context.current?.close()
    },
    []
  )

  function speakHere() {
    const words = new SpeechSynthesisUtterance(text)
    words.voice = voice
    words.lang = voice!.lang
    words.onend = words.onerror = () => setState('quiet')
    speechSynthesis.cancel()
    speechSynthesis.speak(words)
    setState('speaking')
  }

  async function speak() {
    setProblem(null)
    if (!request) return speakHere()
    // Made in the click itself: browsers allow sound only after one.
    const player = (context.current ??= new AudioContext())
    void player.resume()
    const asked = new AbortController()
    waiting.current = asked
    setState('loading')
    try {
      sound.current ??= await player.decodeAudioData(
        await postForFile(request.url, request.body, asked.signal)
      )
      if (asked.signal.aborted) return
      const node = player.createBufferSource()
      node.buffer = sound.current
      node.connect(player.destination)
      node.onended = () => setState('quiet')
      node.start()
      source.current = node
      setState('speaking')
    } catch (error) {
      if (asked.signal.aborted) return
      if (voice) return speakHere()
      setState('quiet')
      setProblem((error instanceof PostFailed && error.shown) || 'This could not be read aloud.')
    }
  }

  if (!request && !voice) return null
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        disabled={silenced}
        onClick={() => (state === 'quiet' ? void speak() : stop())}
      >
        {state === 'quiet'
          ? request
            ? 'Read aloud (AI voice)'
            : 'Read aloud'
          : state === 'loading'
            ? 'Fetching the voice… Stop'
            : 'Stop reading'}
      </Button>
      {problem ? (
        <span role="alert" className="text-sm text-red-700">
          {problem}
        </span>
      ) : null}
    </>
  )
}
