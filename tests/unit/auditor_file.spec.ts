import { crc32, inflateRawSync } from 'node:zlib'
import { test } from '@japa/runner'
import {
  auditorMonths,
  auditorPeriodProblem,
  auditorRange,
  correctionOf,
  stepAfter,
  wasAsked,
} from '#domain/auditor_file'
import { ZipWriter } from '#services/auditor/zip'
import { readFromZip } from '#services/zip_reader'

const NOW = new Date('2026-12-23T10:00:00Z')
const day = (text: string) => new Date(`2026-12-${text}T12:00:00Z`)

test.group('The period of the file for an auditor', () => {
  test('whole months in UTC, the last one included', ({ assert }) => {
    const { from, to } = auditorRange({ from: '2026-10', to: '2026-12' })
    assert.equal(from.toISOString(), '2026-10-01T00:00:00.000Z')
    assert.equal(to.toISOString(), '2027-01-01T00:00:00.000Z')
  })

  test('{from} to {to}: {fine}')
    .with([
      { from: '2026-12', to: '2026-12', fine: true },
      { from: '2026-01', to: '2026-12', fine: true },
      { from: '2025-12', to: '2026-12', fine: false },
      { from: '2026-12', to: '2026-11', fine: false },
      { from: '2026-12', to: '2027-01', fine: false },
    ])
    .run(({ assert }, { from, to, fine }) => {
      assert.equal(auditorPeriodProblem({ from, to }, NOW) === null, fine)
    })

  test('no month from before the company was here', ({ assert }) => {
    assert.deepEqual(auditorMonths(NOW, new Date('2026-11-30T23:00:00Z')), ['2026-12', '2026-11'])
    assert.lengthOf(auditorMonths(NOW, new Date('2010-01-01T00:00:00Z')), 36)
    // The clock of the database may be a moment ahead of ours.
    assert.deepEqual(auditorMonths(NOW, new Date('2027-01-01T00:00:00Z')), ['2026-12'])
  })
})

test.group('What people did with a suggestion', () => {
  test('a correction belongs to the suggestion that was on the page', ({ assert }) => {
    const correction = { score: 2, at: day('05'), byId: 1 }
    const about = (from: Date, until: Date | null) =>
      correctionOf(correction, { from, until })?.about ?? null
    assert.equal(about(day('01'), null), 'this suggestion')
    assert.equal(about(day('01'), day('08')), 'this suggestion')
    // Replaced before anybody corrected it.
    assert.isNull(about(day('01'), day('03')))
    // Scored again after the correction, which still counts.
    assert.equal(about(day('08'), null), 'an earlier suggestion')
    assert.isNull(about(day('08'), day('09')))
    assert.isNull(correctionOf(undefined, { from: day('01'), until: null }))
  })

  test('the next step is the first one after it', ({ assert }) => {
    const steps = [{ at: day('01') }, { at: day('05') }, { at: day('07') }]
    assert.equal(stepAfter(steps, day('03')), steps[1])
    assert.isNull(stepAfter(steps, day('08')))
    assert.isNull(stepAfter([], day('08')))
  })

  test('no model was asked about a topic without an answer', ({ assert }) => {
    assert.isTrue(wasAsked({ score: 1, gap: null }))
    assert.isTrue(wasAsked({ score: null, gap: 'undecided' }))
    assert.isTrue(wasAsked({ score: null, gap: 'failed' }))
    assert.isFalse(wasAsked({ score: null, gap: 'no_answer' }))
    assert.isFalse(wasAsked({ score: null, gap: 'not_reached' }))
  })
})

test.group('Writing a ZIP', () => {
  test('files written side by side come out whole', async ({ assert }) => {
    const zip = new ZipWriter()
    const one = zip.entry('one.csv')
    await zip.add('folder/two.txt', 'Zwölf Größen, naïve.\n')
    let expected = ''
    for (let line = 0; line < 20_000; line++) {
      const text = `${line},${Math.sin(line)}\r\n`
      expected += text
      await one.write(text)
    }
    await zip.add('empty.txt', '')
    const bytes = await zip.finish()

    const files = await readFromZip(bytes, ['one.csv', 'two.txt', 'empty.txt'])
    assert.equal(files.get('one.csv')!.toString(), expected)
    assert.equal(files.get('two.txt')!.toString(), 'Zwölf Größen, naïve.\n')
    assert.equal(files.get('empty.txt')!.length, 0)

    // The first local header, checked by hand: checksum and sizes stand in it.
    assert.equal(bytes.readUInt32LE(0), 0x04034b50)
    const packed = bytes.subarray(30 + 7, 30 + 7 + bytes.readUInt32LE(18))
    const unpacked = inflateRawSync(packed)
    assert.equal(unpacked.length, bytes.readUInt32LE(22))
    assert.equal(crc32(unpacked), bytes.readUInt32LE(14))
  })
})
