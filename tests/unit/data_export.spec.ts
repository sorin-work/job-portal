import { test } from '@japa/runner'
import {
  EXPORT_FILES,
  EXPORT_FILE_KEYS,
  archiveName,
  chooseFiles,
  jsonName,
  nextExportAt,
  pathInArchive,
  readmePage,
  sizeText,
  type ReadmeFacts,
} from '#domain/data_export'

const facts: ReadmeFacts = {
  madeAt: new Date('2026-12-23T22:17:54Z'),
  person: { name: 'Ana <script>alert(1)</script>', email: 'ana@example.com' },
  counts: [{ file: 'written', lists: [{ name: 'forms_about_talks', rows: 2 }] }],
  files: { inside: 0, links: [], unreadable: [] },
  site: 'https://jobs.example',
}

test.group("The archive with somebody's data", () => {
  test('names in it are ours, whatever the file was called', ({ assert }) => {
    assert.equal(pathInArchive('cv', 'application', 7, 'cvs/abc.pdf'), 'files/cv/application-7.pdf')
    assert.equal(pathInArchive('cv', 'profile', null, 'cvs/abc.pdf'), 'files/cv/profile.pdf')
    assert.equal(
      pathInArchive('videos', 'video', 1, 'x/../../etc/passwd'),
      'files/videos/video-1.bin'
    )
    assert.equal(archiveName(new Date('2026-01-02T23:00:00Z')), 'my-data-2026-01-02.zip')
    assert.equal(jsonName('written'), 'what_was_written_about_you.json')
    const names = EXPORT_FILE_KEYS.map(jsonName)
    assert.equal(new Set(names).size, Object.keys(EXPORT_FILES).length)
    for (const name of names) assert.match(name, /^[a-z_]+\.json$/)
  })

  test('small files go in first, so a video cannot keep out the CVs', ({ assert }) => {
    const [video, cv, sound] = [{ size: 900 }, { size: 10 }, { size: 90 }]
    const files = [video, cv, sound]
    assert.sameMembers([...chooseFiles(files, 1000)], files)
    assert.sameMembers([...chooseFiles(files, 999)], [cv, sound])
    assert.sameMembers([...chooseFiles(files, 100)], [cv, sound])
    assert.sameMembers([...chooseFiles(files, 0)], [])
  })

  test('once an hour, and one that failed does not count', ({ assert }) => {
    const askedAt = new Date('2026-12-23T10:00:00Z')
    const next = new Date('2026-12-23T11:00:00Z')
    assert.deepEqual(nextExportAt({ state: 'ready', askedAt }), next)
    assert.deepEqual(nextExportAt({ state: 'waiting', askedAt }), next)
    assert.isNull(nextExportAt({ state: 'failed', askedAt }))
  })

  test('sizes for people', ({ assert }) => {
    assert.deepEqual([1, 24_000, 1_500_000, 314_572_800].map(sizeText), [
      '1 KB',
      '23 KB',
      '1.4 MB',
      '300 MB',
    ])
  })

  test('the page says who, when and how much, and runs nothing', ({ assert }) => {
    const page = readmePage(facts)
    assert.include(page, 'Ana &lt;script&gt;')
    assert.notInclude(page, '<script')
    assert.include(page, '2026-12-23 22:17 UTC')
    assert.include(page, 'forms about talks: 2')
    assert.include(page, 'href="what_was_written_about_you.json"')
    assert.notInclude(page, 'too large')
    assert.notInclude(page, 'could not be read')
  })

  test('it names the files that are not inside', ({ assert }) => {
    const page = readmePage({
      ...facts,
      files: {
        inside: 1,
        links: [{ url: 'https://jobs.example/account/export/files/video/3', size: 400_000_000 }],
        unreadable: ['files/cv/profile.pdf'],
      },
    })
    assert.include(page, 'is one file')
    assert.include(page, 'href="https://jobs.example/account/export/files/video/3"')
    assert.include(page, '381 MB')
    assert.include(page, 'files/cv/profile.pdf')
  })
})
