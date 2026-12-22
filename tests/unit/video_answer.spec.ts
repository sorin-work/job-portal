import { readFileSync } from 'node:fs'
import { test } from '@japa/runner'
import { inspectMedia, inspectMediaParts } from '#domain/media_file'
import { ConnectionLost, PartRefused, sendInParts } from '#domain/send_in_parts'
import {
  VIDEO_PART_BYTES,
  VIDEO_QUESTIONS,
  DEFAULT_VIDEO_QUESTIONS,
  partLength,
  unanswered,
  videoContainer,
  videoProblem,
  videoRequestState,
} from '#domain/video_answer'

const recorded = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../fixtures/recordings/${name}`, import.meta.url)))

test.group('Video answers: the rules', () => {
  test('only a video, and not longer than the question allows', ({ assert }) => {
    const video = { container: 'webm' as const, hasAudio: true, hasVideo: true, seconds: 58 }
    assert.isNull(videoProblem(video, 60))
    // The browser stops a moment late.
    assert.isNull(videoProblem({ ...video, seconds: 62 }, 60))
    assert.include(videoProblem({ ...video, seconds: 80 }, 60)!, '60 seconds')
    assert.isNull(videoProblem({ ...video, hasAudio: false }, 60), 'sign language needs no sound')
    assert.include(videoProblem({ ...video, hasVideo: false }, 60)!, 'not a video')
    assert.isNotNull(videoProblem({ ...video, container: 'ogg' }, 60))
    assert.isNotNull(videoProblem(null, 60))
  })

  test('the first bytes say what it is', ({ assert }) => {
    assert.equal(videoContainer(recorded('video.webm')), 'webm')
    assert.equal(videoContainer(recorded('spoken.mp4')), 'mp4')
    for (const text of ['', 'OggS and more', '<html><script>', '%PDF-1.7']) {
      assert.isNull(videoContainer(Buffer.from(text)))
    }
  })

  test('every part but the last has the same length', ({ assert }) => {
    const size = 2 * VIDEO_PART_BYTES + 10
    assert.equal(partLength(size, 0), VIDEO_PART_BYTES)
    assert.equal(partLength(size, 2 * VIDEO_PART_BYTES), 10)
    assert.equal(partLength(size, size), 0)
  })

  test('sent is over whatever happens next, and closed comes before expired', ({ assert }) => {
    const now = new Date('2026-05-10T12:00:00Z')
    const facts = {
      sent: false,
      applicationActive: true,
      onHold: false,
      expiresAt: new Date('2026-05-11T12:00:00Z'),
    }
    const past = new Date('2026-05-09T12:00:00Z')
    assert.equal(videoRequestState(facts, now), 'open')
    assert.equal(videoRequestState({ ...facts, onHold: true }, now), 'hold')
    assert.equal(videoRequestState({ ...facts, expiresAt: past }, now), 'expired')
    assert.equal(
      videoRequestState({ ...facts, expiresAt: past, applicationActive: false }, now),
      'closed'
    )
    assert.equal(videoRequestState({ ...facts, sent: true, applicationActive: false }, now), 'sent')
  })

  test('what is missing, and a start for the form', ({ assert }) => {
    assert.deepEqual(unanswered(3, [2, 0]), [1])
    assert.deepEqual(unanswered(2, [0, 1]), [])
    assert.isAtLeast(DEFAULT_VIDEO_QUESTIONS.length, VIDEO_QUESTIONS.min)
  })
})

test.group('A file that is read in pieces', () => {
  test('is the same as one in memory', async ({ assert }) => {
    for (const name of ['video.webm', 'spoken.webm', 'spoken.mp4']) {
      const bytes = recorded(name)
      const read = async (at: number, length: number) => bytes.subarray(at, at + length)
      assert.deepEqual(await inspectMediaParts(bytes.length, read), inspectMedia(bytes))
    }
  })

  test('large parts are skipped, not loaded', async ({ assert }) => {
    // An element nobody reads, 40 MB long, between the head and the pictures.
    const video = recorded('video.webm')
    const padding = 40 * 1024 * 1024
    const head = Buffer.alloc(9)
    head[0] = 0xec
    head.writeBigUInt64BE(BigInt(padding) | (1n << 56n), 1)
    const cut = Buffer.from(video).indexOf(Buffer.from([0x1f, 0x43, 0xb6, 0x75]))
    const parts = [video.subarray(0, cut), head, null, video.subarray(cut)]
    const size = video.length + head.length + padding
    let loaded = 0
    const read = async (at: number, length: number) => {
      const out = new Uint8Array(Math.max(0, Math.min(length, size - at)))
      loaded += out.length
      let from = 0
      for (const part of parts) {
        const end = from + (part?.length ?? padding)
        if (part) {
          for (let i = Math.max(at, from); i < Math.min(at + out.length, end); i++) {
            out[i - at] = part[i - from]
          }
        }
        from = end
      }
      return out
    }
    const facts = await inspectMediaParts(size, read)
    assert.deepEqual(facts, inspectMedia(video))
    assert.isBelow(loaded, 1024 * 1024)
  })
})

/** A server that keeps what comes in the right order, and can be told to fail. */
function server(size: number, failures: Array<'before' | 'after' | Error | null> = []) {
  let received = 0
  let finished = 0
  const fail = (when: 'before' | 'after') => {
    if (failures[0] === when) {
      failures.shift()
      throw new TypeError('Failed to fetch')
    }
  }
  return {
    waits: [] as number[],
    sent: [] as number[],
    get received() {
      return received
    },
    get finished() {
      return finished
    },
    options(this: { waits: number[]; sent: number[] }, from = 0) {
      return {
        size,
        received: from,
        partBytes: 10,
        send: async (at: number, to: number) => {
          this.sent.push(at)
          if (failures[0] instanceof Error) throw failures.shift()
          fail('before')
          if (at === received) received = to
          fail('after')
          if (failures[0] === null) failures.shift()
          return received
        },
        finish: async () => {
          finished += 1
        },
        wait: async (seconds: number) => {
          this.waits.push(seconds)
        },
      }
    },
  }
}

test.group('Sending in parts', () => {
  test('in order, then done', async ({ assert }) => {
    const it = server(25)
    await sendInParts(it.options())
    assert.deepEqual(it.sent, [0, 10, 20])
    assert.equal(it.finished, 1)
    assert.deepEqual(it.waits, [])
  })

  test('a lost part is sent again, one whose answer was lost is not stored twice', async ({
    assert,
  }) => {
    const it = server(25, [null, 'before', 'after'])
    await sendInParts(it.options())
    // The second part got lost, then arrived without us hearing of it.
    assert.deepEqual(it.sent, [0, 10, 10, 10, 20])
    assert.equal(it.received, 25)
    assert.deepEqual(it.waits, [1, 2])
  })

  test('goes on from what the server has', async ({ assert }) => {
    const it = server(25)
    await sendInParts({ ...it.options(), size: 10, finish: async () => {} })
    it.sent.length = 0
    await sendInParts(it.options(10))
    assert.deepEqual(it.sent, [10, 20])
  })

  test('gives up after a while, and at once when refused', async ({ assert }) => {
    const gone = server(25, Array(50).fill('before'))
    await assert.rejects(() => sendInParts(gone.options()), ConnectionLost)
    assert.isAbove(gone.waits.length, 5)

    const refused = server(25, [null, new PartRefused('No')])
    await assert.rejects(() => sendInParts(refused.options()), 'No')
    assert.deepEqual(refused.waits, [])
    assert.equal(refused.finished, 0)
  })

  test('the end can be repeated as well', async ({ assert }) => {
    const it = server(5)
    let tries = 0
    const finish = async () => {
      tries += 1
      if (tries < 3) throw new TypeError('Failed to fetch')
    }
    await sendInParts({ ...it.options(), finish })
    assert.equal(tries, 3)
    assert.deepEqual(it.sent, [0])
  })
})
