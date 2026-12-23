import { test } from '@japa/runner'
import { CsvUnreadable, parseCsv } from '#domain/csv_reader'
import { readLinkedInExport } from '#domain/linkedin_export'

const NOW = new Date('2026-12-23T12:00:00Z')
const POSITIONS = 'Company Name,Title,Description,Location,Started On,Finished On'
const jobsOf = (...lines: string[]) =>
  readLinkedInExport({ 'Positions.csv': [POSITIONS, ...lines].join('\n') }, NOW)

test.group('Reading CSV', () => {
  test('quotes, commas, line breaks, a byte order mark and every kind of line end', ({
    assert,
  }) => {
    assert.deepEqual(parseCsv('\uFEFFa,"b ""x"", y","c\r\nd"\r\n\n1,,\n"","é"\r2,3,'), [
      ['a', 'b "x", y', 'c\r\nd'],
      ['1', '', ''],
      ['', 'é'],
      ['2', '3', ''],
    ])
    assert.deepEqual(parseCsv(''), [])
  })

  test('refuses a quote without an end, and more than is sensible', ({ assert }) => {
    assert.throws(() => parseCsv('a\n"b,c\n1,2'), CsvUnreadable as any)
    assert.throws(() => parseCsv('a\n'.repeat(5002)), CsvUnreadable as any)
    assert.throws(() => parseCsv(','.repeat(300)), CsvUnreadable as any)
  })
})

test.group('An export from LinkedIn', () => {
  test('positions: months, years only, still there, and line breaks', ({ assert }) => {
    const { experiences } = jobsOf(
      'Copperfield,Engineer,"One,\ntwo",Leeds,Mar 2021,',
      'Halden Council,Admin,,,2015,2017',
      'Halden Council,Admin,,,2015,2017'
    )
    assert.deepEqual(experiences, [
      {
        title: 'Engineer',
        company: 'Copperfield',
        location: 'Leeds',
        startMonth: '2021-03',
        endMonth: null,
        description: 'One,\ntwo',
        notes: [],
      },
      {
        title: 'Admin',
        company: 'Halden Council',
        location: null,
        startMonth: '2015-01',
        endMonth: '2017-12',
        description: null,
        notes: ['only_years'],
      },
    ])
  })

  test('dates: {0} to {1}')
    .with([
      ['Mar 2021', 'sometime', '2021-03', null, 'no_end'],
      ['3/4/2021', 'May 2022', '', null, 'no_start'],
      ['Mär 2021', 'Dez 2021', '2021-03', '2021-12', undefined],
      ['', '', '', null, 'no_start'],
      ['Mar 2022', 'Mar 2021', '', null, 'no_start'],
    ] as Array<[string, string, string, string | null, string | undefined]>)
    .run(({ assert }, [from, to, startMonth, endMonth, note]) => {
      const [job] = jobsOf(`A,B,,,${from},${to}`).experiences
      assert.include(job, { startMonth, endMonth })
      assert.deepEqual(job.notes, note ? [note as any] : [])
    })

  test('without the column for the end nobody is said to be still there', ({ assert }) => {
    const text = 'Company Name,Title,Started On\nA,B,Mar 2021'
    const [job] = readLinkedInExport({ 'Positions.csv': text }, NOW).experiences
    assert.deepEqual(job.notes, ['no_end'])
  })

  test('notes before the header, other capitals and another order', ({ assert }) => {
    const text = 'Notes:\n"Some, words"\n\nstarted on,TITLE,Company  Name\nMar 2021,B,A\n'
    const { experiences } = readLinkedInExport({ 'Positions.csv': text }, NOW)
    assert.include(experiences[0], { company: 'A', title: 'B', startMonth: '2021-03' })
  })

  test('unknown columns give nothing, and it says which were found', ({ assert }) => {
    const { experiences, remarks } = readLinkedInExport(
      { 'Positions.csv': 'Firma,Titel,Beginn\nA,B,Mär 2021', 'Skills.csv': null },
      NOW
    )
    assert.lengthOf(experiences, 0)
    const text = remarks.join('\n')
    assert.include(text, 'it starts with: Firma, Titel, Beginn')
    assert.include(text, 'Skills.csv is not saved as UTF-8')
    assert.include(text, 'There is no Education.csv')
    assert.notInclude(text, 'There is no Skills.csv')
  })

  test('a line with too many cells is left out instead of shifted', ({ assert }) => {
    const { experiences, remarks } = jobsOf('A,B,one, two,Leeds,Mar 2021,', 'C,D,,,Mar 2020,')
    assert.deepEqual(
      experiences.map((job) => job.company),
      ['C']
    )
    assert.include(remarks[1], '1 line of Positions.csv could not be read')
  })

  test('profile, education and skills', ({ assert }) => {
    const result = readLinkedInExport(
      {
        'Profile.csv':
          'First Name,Birth Date,Headline,Summary,Geo Location\nMara,1 May 1990,Engineer\u0000\u202E,"Hello\n\nthere",Leeds\n',
        'Education.csv': 'School Name,Start Date,End Date,Degree Name\nYork,2012,Jul 2015,BSc\n',
        'Skills.csv': `Name\nGo\nGO\nC++\n${'long '.repeat(12)}\n数据\n`,
      },
      NOW
    )
    assert.include(result, { headline: 'Engineer', summary: 'Hello\n\nthere', location: 'Leeds' })
    assert.deepEqual(result.educations, [
      { school: 'York', degree: 'BSc', field: null, startYear: 2012, endYear: 2015, notes: [] },
    ])
    assert.deepEqual(
      result.skills.map((skill) => skill.name),
      ['Go', 'C++']
    )
    assert.isTrue(result.remarks.some((remark) => remark.startsWith('2 skills are left out')))
    assert.notInclude(JSON.stringify(result), '1990')
  })
})
