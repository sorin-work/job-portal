import { readFile } from 'node:fs/promises'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import { readFromZip, ZIP_LIMITS, ZipRefused } from '#services/zip_reader'
import { makeZip, type ZipFile } from '#tests/make_zip'

const WANTED = ['Positions.csv', 'Skills.csv'] as const
const skills: ZipFile = { name: 'Skills.csv', data: 'Name\nGo\n' }

const read = async (zip: Buffer) =>
  Object.fromEntries(
    [...(await readFromZip(zip, WANTED))].map(([name, data]) => [name, data.toString()])
  )

async function reasonOf(zip: Buffer) {
  try {
    await readFromZip(zip, WANTED)
    return null
  } catch (error) {
    if (!(error instanceof ZipRefused)) throw error
    return error.reason
  }
}

test.group('Reading a ZIP file', () => {
  test('only the wanted files, packed or stored, with any capitals', async ({ assert }) => {
    const zip = makeZip([
      { name: 'messages.csv', data: 'secret' },
      { name: 'POSITIONS.csv', data: 'Title\nü', stored: true },
      skills,
    ])
    assert.deepEqual(await read(zip), { 'Positions.csv': 'Title\nü', 'Skills.csv': 'Name\nGo\n' })
  })

  test('an archive as the zip program writes it', async ({ assert }) => {
    const zip = await readFile(app.makePath('tests/fixtures/linkedin/export.zip'))
    const files = await read(zip)
    assert.equal(files['Skills.csv'], 'Name\nKubernetes\nPostgreSQL\nC++\n')
  })

  test('in a folder, with a comment, the one nearer to the top', async ({ assert }) => {
    const zip = makeZip(
      [
        { name: 'Export/old/Skills.csv', data: 'old' },
        { name: 'Export/Skills.csv', data: 'new' },
      ],
      { comment: 'PK\x05\x06 not the end' }
    )
    assert.deepEqual(await read(zip), { 'Skills.csv': 'new' })
  })

  test('what is not wanted is never unpacked, so it may be anything', async ({ assert }) => {
    const zip = makeZip([
      { name: '../../etc/passwd', data: 'x', method: 99, crc: 1 },
      { name: 'inner.zip', data: makeZip([{ name: 'Positions.csv', data: 'inside' }]) },
      { name: 'locked.csv', data: 'x', flags: 1 },
      skills,
    ])
    assert.deepEqual(await read(zip), { 'Skills.csv': 'Name\nGo\n' })
  })

  test('refuses {0}')
    .with([
      ['something else', Buffer.from('%PDF-1.7 and so on, long enough to look'), 'broken'],
      ['nothing', Buffer.alloc(0), 'broken'],
      ['half a file', makeZip([skills]).subarray(0, 60), 'broken'],
      ['a password', makeZip([{ ...skills, flags: 1 }]), 'encrypted'],
      ['another method', makeZip([{ ...skills, method: 14 }]), 'unsupported'],
      ['zip64', makeZip([skills], { count: 0xffff }), 'unsupported'],
      ['a wrong count', makeZip([skills, skills], { count: 1 }), 'broken'],
      ['too many files', makeZip([skills], { count: ZIP_LIMITS.entries + 1 }), 'too_big'],
      ['two of the same name', makeZip([skills, { ...skills, data: 'Name\nC' }]), 'duplicate'],
      ['a wrong checksum', makeZip([{ ...skills, crc: 5 }]), 'broken'],
      ['a wrong size', makeZip([{ ...skills, size: 3 }]), 'broken'],
      ['two names for one file', makeZip([{ ...skills, localName: 'Other.csv.' }]), 'broken'],
      ['an offset outside', makeZip([{ ...skills, offset: 0xfffffff0 }]), 'broken'],
      ['a directory elsewhere', makeZip([skills], { start: 4 }), 'broken'],
      ['no deflate data', makeZip([{ ...skills, stored: true, method: 8 }]), 'broken'],
    ] as Array<[string, Buffer, string]>)
    .run(async ({ assert }, [, zip, reason]) => {
      assert.equal(await reasonOf(zip), reason)
    })

  test('a bomb is stopped while it unpacks, whatever size it claims', async ({ assert }) => {
    const data = Buffer.alloc(60 * 1024 * 1024)
    const honest = makeZip([{ name: 'Skills.csv', data }])
    const lying = makeZip([{ name: 'Skills.csv', data, size: 100 }])
    assert.isBelow(lying.length, 100_000)
    assert.equal(await reasonOf(honest), 'too_big')
    // Only zlib itself can have noticed: compared afterwards, a size that is not
    // the one claimed would be "broken".
    assert.equal(await reasonOf(lying), 'too_big')
  })
})
