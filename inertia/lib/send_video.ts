import { PostFailed, postBytes, postJson } from '~/lib/post_json'
import { PartRefused, sendInParts } from '@domain/send_in_parts'

/** What is on its way, so that a second try goes on where the first stopped. */
export type VideoUpload = {
  video: Blob
  question: number
  started: { id: number; received: number; partBytes: number } | null
}

/** Waits, but not longer than until the connection is back. */
function wait(seconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer)
      window.removeEventListener('online', done)
      signal.removeEventListener('abort', stop)
      resolve()
    }
    const stop = () => {
      done()
      reject(new DOMException('Stopped', 'AbortError'))
    }
    const timer = setTimeout(done, seconds * 1000)
    window.addEventListener('online', done)
    signal.addEventListener('abort', stop)
  })
}

/** What the server does not want will not get better by sending it again. */
function judge(error: unknown): never {
  if (error instanceof PostFailed && error.status >= 400 && error.status < 500) {
    // 400 is a part that broke off on the way, 408 a proxy that waited too long.
    if (error.status !== 400 && error.status !== 408) {
      throw new PartRefused(
        error.shown ?? 'Something is not right. Please reload the page.',
        error.status === 429
      )
    }
  }
  throw error
}

/**
 * Sends a recording in parts and has the server make it the answer. Throws a
 * PartRefused with something to show, or a ConnectionLost; `upload` then
 * knows how far it got.
 */
export async function sendVideo(
  url: string,
  upload: VideoUpload,
  signal: AbortSignal,
  onProgress: (share: number, waiting: boolean) => void
) {
  const { video, question } = upload
  try {
    upload.started ??= await postJson<NonNullable<VideoUpload['started']>>(
      url,
      { question, size: video.size },
      signal
    ).catch(judge)
    const { started } = upload
    const one = `${url}/${started.id}`
    onProgress(started.received / video.size, false)
    await sendInParts({
      size: video.size,
      received: started.received,
      partBytes: started.partBytes,
      send: async (from, to) => {
        try {
          // Without a type of its own, which no parser on the way has to know.
          const part = video.slice(from, to, 'application/octet-stream')
          const at = `${one}/parts?at=${from}`
          const { received } = await postBytes<{ received: number }>(at, part, signal)
          return received
        } catch (error) {
          // It has more or less than we thought, and says how much.
          const there = (error as PostFailed).details as { received?: number } | null
          if (
            error instanceof PostFailed &&
            error.status === 409 &&
            there?.received !== undefined
          ) {
            return there.received
          }
          return judge(error)
        }
      },
      finish: async () => {
        await postJson(`${one}/finish`, {}, signal).catch(judge)
      },
      wait: (seconds) => wait(seconds, signal),
      onProgress: (received, waiting) => {
        started.received = received
        onProgress(received / video.size, waiting)
      },
    })
  } catch (error) {
    if (error instanceof PartRefused && !error.passes) upload.started = null
    throw error
  }
}
