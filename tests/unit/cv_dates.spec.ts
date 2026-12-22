import { test } from '@japa/runner'
import { readJobMonths, readPeriod, readStudyYears } from '#domain/cv_dates'

const now = new Date('2026-08-15T10:00:00Z')

/** "2021-03", "2021" for a year alone, "now" for something that goes on. */
function show(text: string) {
  const { start, end, ongoing } = readPeriod(text, now)
  const point = (at: typeof start) =>
    at && (at.exact ? `${at.year}-${String(at.month).padStart(2, '0')}` : String(at.year))
  return [point(start), ongoing ? 'now' : point(end)].filter(Boolean).join(' > ')
}

test.group('Dates in a CV', () => {
  test('reads {0} as {1}')
    .with([
      ['2021-03', '2021-03'],
      ['2021-03-15', '2021-03'],
      ['2021/3', '2021-03'],
      ['03/2021', '2021-03'],
      ['3.2021', '2021-03'],
      ['15.03.2021', '2021-03'],
      ['03/15/2021', '2021-03'],
      ['03/21', '2021-03'],
      ['11/98', '1998-11'],
      ['March 2021', '2021-03'],
      ['Mar. 2021', '2021-03'],
      ['March 15, 2021', '2021-03'],
      ['15th March 2021', '2021-03'],
      ["Sept '17", '2017-09'],
      ['2021 March', '2021-03'],
      ['2021', '2021'],
      ['Summer 2020', '2020'],
      ['Q3 2020', '2020'],
      ['since March 2021', '2021-03 > now'],
      ['03/2021 - present', '2021-03 > now'],
      ['03/2021 – 06/2023', '2021-03 > 2023-06'],
      ['2021-03 - 2023-06', '2021-03 > 2023-06'],
      ['2015 – 2017', '2015 > 2017'],
      ['2019-21', '2019 > 2021'],
      ['2019/20', '2019 > 2020'],
      ['Jan – Mar 2021', '2021-01 > 2021-03'],
      ['03 – 06/2021', '2021-03 > 2021-06'],
      ['Mar 19 - Jun 21', '2019-03 > 2021-06'],
      ['seit März 2019', '2019-03 > now'],
      ['10/2013 bis heute', '2013-10 > now'],
      ["depuis janvier 2020 à aujourd'hui", '2020-01 > now'],
      ['août 2018 – déc. 2019', '2018-08 > 2019-12'],
      ['marzo de 2021 - actualidad', '2021-03 > now'],
      ['settembre 2019 – in corso', '2019-09 > now'],
      ['maart 2019 - heden', '2019-03 > now'],
      ['styczeń 2020 – obecnie', '2020-01 > now'],
      ['квітень 2020 – по теперішній час', '2020-04 > now'],
      ['май 2019 – н.в.', '2019-05 > now'],
      ['Ιανουαρίου 2017 – Μαρτίου 2020', '2017-01 > 2020-03'],
      ['2021年3月 - 至今', '2021-03 > now'],
      ['present', 'now'],
      ['', ''],
      ['a long time ago', ''],
      ['13/2021', '2021'],
      ['ISO 9001', ''],
      ['1066', ''],
    ])
    .run(({ assert }, [text, expected]) => assert.equal(show(text), expected))

  test('a job gets the months from its start and its end', ({ assert }) => {
    const months = (start: string, end = '') => readJobMonths(start, end, now)
    assert.deepEqual(months('March 2021', 'June 2023'), {
      startMonth: '2021-03',
      endMonth: '2023-06',
      ongoing: false,
      onlyYears: false,
    })
    assert.include(months('03/2021 - present'), { startMonth: '2021-03', ongoing: true })
    assert.include(months('2021-03', 'present'), { endMonth: '', ongoing: true })
    assert.include(months('2021-03'), { endMonth: '', ongoing: false })
  })

  test('years without months cover the whole years, up to today', ({ assert }) => {
    const past = readJobMonths('2015', '2017', now)
    assert.include(past, { startMonth: '2015-01', endMonth: '2017-12', onlyYears: true })
    const thisYear = readJobMonths('2024', '2026', now)
    assert.include(thisYear, { startMonth: '2024-01', endMonth: '2026-08', onlyYears: true })
  })

  test('dates that make no sense for a job come back empty', ({ assert }) => {
    assert.equal(readJobMonths('June 2023', 'March 2021', now).startMonth, '')
    assert.equal(readJobMonths('January 2027', '', now).startMonth, '')
    assert.equal(readJobMonths('', '2021', now).startMonth, '')
    // A contract with an end in the future goes on today.
    assert.include(readJobMonths('2025-01', '2027-06', now), { endMonth: '', ongoing: true })
  })

  test('a course has years, and a single one is the last', ({ assert }) => {
    const years = (start: string, end = '', when = '') => readStudyYears(start, end, when, now)
    assert.deepEqual(years('2012', '2015'), { startYear: 2012, endYear: 2015 })
    assert.deepEqual(years('', '', '2012 – 2015'), { startYear: 2012, endYear: 2015 })
    assert.deepEqual(years('', '', 'June 2015'), { startYear: null, endYear: 2015 })
    assert.deepEqual(years('2024', 'present'), { startYear: 2024, endYear: null })
    assert.deepEqual(years('2018', '2015'), { startYear: null, endYear: null })
  })
})
