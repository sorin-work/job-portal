import { readFileSync } from 'node:fs'
import { test } from '@japa/runner'
import { inspectMedia } from '#domain/media_file'

/** Recorded by Chromium with MediaRecorder, from its artificial microphone. */
const recorded = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../fixtures/recordings/${name}`, import.meta.url)))

/** An Ogg page: the codec's header or nothing, and how many samples are done. */
function oggPage(first: boolean, position: bigint, content: Buffer) {
  const head = Buffer.alloc(28)
  head.write('OggS', 0, 'latin1')
  head[5] = first ? 2 : 0
  head.writeBigInt64LE(position, 6)
  head[26] = 1
  head[27] = content.length
  return Buffer.concat([head, content])
}
function opusHead(skipped: number) {
  const head = Buffer.alloc(19)
  head.write('OpusHead', 0, 'latin1')
  head.writeUInt16LE(skipped, 10)
  return head
}

function box(name: string, ...content: Buffer[]) {
  const body = Buffer.concat(content)
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length + 8)
  head.write(name, 4, 'latin1')
  return Buffer.concat([head, body])
}
const words = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 4)
  values.forEach((value, i) => out.writeUInt32BE(value, i * 4))
  return out
}

test.group('What is in a recording', () => {
  test('a WebM from a browser, which carries no length', ({ assert }) => {
    const facts = inspectMedia(recorded('spoken.webm'))!
    assert.equal(facts.container, 'webm')
    assert.isTrue(facts.hasAudio)
    assert.isFalse(facts.hasVideo)
    assert.closeTo(facts.seconds, 2, 0.3)
  })

  test('an MP4 from a browser, in fragments', ({ assert }) => {
    const facts = inspectMedia(recorded('spoken.mp4'))!
    assert.equal(facts.container, 'mp4')
    assert.isTrue(facts.hasAudio)
    assert.isFalse(facts.hasVideo)
    assert.closeTo(facts.seconds, 2, 0.3)
  })

  test('a picture does not hide', ({ assert }) => {
    const facts = inspectMedia(recorded('video.webm'))!
    assert.isTrue(facts.hasVideo)
    assert.isTrue(facts.hasAudio)
  })

  test('an Ogg with Opus counts 48,000 samples a second', ({ assert }) => {
    const file = Buffer.concat([
      oggPage(true, 0n, opusHead(312)),
      oggPage(false, 48_000n * 90n + 312n, Buffer.from('sound')),
      // "Nothing ended on this page".
      oggPage(false, -1n, Buffer.from('sound')),
    ])
    assert.deepEqual(inspectMedia(file), {
      container: 'ogg',
      hasAudio: true,
      hasVideo: false,
      seconds: 90,
    })
  })

  test('a finished MP4 says how long it is', ({ assert }) => {
    const handler = (kind: string) => box('hdlr', words(0, 0), Buffer.from(kind), words(0, 0, 0))
    const file = Buffer.concat([
      box('ftyp', Buffer.from('M4A '), words(0)),
      box('mdat', Buffer.alloc(50)),
      box(
        'moov',
        box('mvhd', words(0, 0, 0, 1000, 240_000)),
        box(
          'trak',
          box('tkhd', words(0, 0, 0, 1)),
          box('mdia', box('mdhd', words(0, 0, 0, 44_100, 240 * 44_100)), handler('soun'))
        )
      ),
    ])
    const facts = inspectMedia(file)!
    assert.equal(facts.seconds, 240)
    assert.isTrue(facts.hasAudio)
  })

  test('other files, and recordings with nothing in them', ({ assert }) => {
    const webm = recorded('spoken.webm')
    for (const bytes of [
      new Uint8Array(),
      new Uint8Array([0x1a]),
      Buffer.from('%PDF-1.7 and so on'),
      Buffer.from('<html><script>alert(1)</script></html>'),
      Buffer.from('RIFF....WAVEfmt '),
      // The head of a WebM without any sound after it.
      webm.subarray(0, 60),
      Buffer.from('OggS'),
      box('ftyp', Buffer.from('M4A '), words(0)),
    ]) {
      assert.isNull(inspectMedia(bytes))
    }
  })

  test('a broken file ends the reading and never hangs or throws', ({ assert }) => {
    for (const name of ['spoken.webm', 'spoken.mp4']) {
      const whole = recorded(name)
      for (let length = 0; length < whole.length; length += 7) {
        inspectMedia(whole.subarray(0, length))
      }
      for (let at = 0; at < whole.length; at += 3) {
        const broken = whole.slice()
        broken[at] ^= 0xff
        const facts = inspectMedia(broken)
        assert.isTrue(facts === null || facts.seconds > 0)
      }
    }
  })
})
