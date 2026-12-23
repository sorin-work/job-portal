import { auditorPeriodText, dayText, type AuditorPeriod } from '#domain/auditor_file'
import { explainUse } from '#presenters/auditor_presenter'
import { MODEL_USES, NO_USE, type UseInForce } from '#services/auditor/sources'
import type { RecordFile } from '#services/auditor/types'
import { LLM_PURPOSES, type LlmPurpose } from '#domain/llm'

export type FileSummary = {
  record: RecordFile
  rows: number
  changed: number
  /** Of accounts that were deleted since. */
  forgotten: number
}

type Facts = {
  period: AuditorPeriod
  now: Date
  files: FileSummary[]
  checks: number
  uncounted: number
  columns: { first: Record<string, string>; last: Record<string, string> }
}

const WIDTH = 88

/** Broken at spaces, for whoever opens it in a plain editor. */
function wrap(text: string, indent = '') {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    if (line && indent.length + line.length + 1 + word.length > WIDTH) {
      lines.push(indent + line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  return [...lines, indent + line].join('\n')
}

const heading = (text: string) => `${text}\n${'='.repeat(text.length)}`
const underline = (text: string) => `${text}\n${'-'.repeat(text.length)}`
const item = (name: string, text: string) => `  ${name}\n${wrap(text, '      ')}`
const blocks = (...parts: string[]) => `${parts.join('\n\n')}\n`

export function readme({ period, now, files, checks, uncounted, columns }: Facts) {
  return blocks(
    heading('What AI models suggested, and what people did'),
    wrap(
      `For ${auditorPeriodText(period)}, whole months in UTC. Made on ${dayText(now)}. A suggestion belongs to the month in which it was made. What people did with it is told as it was on the day of this file, also when that was after the period.`
    ),
    wrap(
      'This is a record from the database of the site. It is no legal advice, and it does not say that anybody keeps any law. It does not name the company, so whoever hands it on has to say whose it is.'
    ),
    underline('What is in it'),
    item(
      'what-the-models-do.txt',
      'What models do for the company with the settings on the day of this file, what they get, who decides and how to object.'
    ),
    ...files.map((file) => describeFile(file)),
    item(
      'models.csv',
      'Every model that was asked for the company in the period, for which purpose, with which instructions, how often it answered and how often it failed. Also where nothing about a person came of it. General interviews count for no company and are not in these numbers. The counts are kept for 13 months, so an older period is empty here.'
    ),
    item(
      'score-checks.csv',
      `Tests of the models of this site that suggest scores: the same invented interview with another name, in a second language or in another order. They look for a large shift in a few invented texts and cannot show that a model is fair. Models a company brought itself are not tested. ${
        checks === 0
          ? 'There is no finished test of the models in this file.'
          : `Finished tests of the models in this file, from any time: ${checks}.`
      }`
    ),
    item(
      'instructions/',
      'The texts of the instructions, named by purpose and fingerprint. They are what the app told the model before the texts of people, word for word. The folder is not there when no row has a fingerprint.'
    ),
    underline('What is missing'),
    ...missing(files, uncounted),
    underline('Who is who'),
    wrap(
      'There is no name, address, text, quote or reason in these files, and no title of an advert or a topic. An applicant is a number that was drawn for this ZIP. The next one gives the same person another number, so that two files cannot be put together into a longer history of one person. For a longer period make one file for all of it.'
    ),
    wrap(
      'That is not the same as anonymous. Whoever can open the pages of the company can find an applicant again by the days and scores. Treat these files as data about people.'
    ),
    wrap(
      'People of the company are named by the role they have on the day of this file. The app does not keep which role they had before.'
    ),
    underline('Columns'),
    'In every file about applicants, in front:',
    ...Object.entries(columns.first).map(([name, text]) => item(name, text)),
    ...files.flatMap(({ record }) => [
      `In ${record.name}:`,
      ...Object.entries(record.columns).map(([name, text]) => item(name, text)),
    ]),
    'In every file about applicants, at the end:',
    ...Object.entries(columns.last).map(([name, text]) => item(name, text))
  )
}

function describeFile({ record, rows, changed }: FileSummary) {
  const counted =
    rows === 0
      ? `No ${record.counts} in this period.`
      : `${rows} rows.${changed > 0 ? ` In ${changed} of them a person put something else in its place.` : ''}`
  return item(record.name, `${record.about} ${counted}`)
}

function missing(files: FileSummary[], uncounted: number) {
  const gone = files.filter(({ forgotten }) => forgotten > 0)
  return [
    gone.length === 0
      ? wrap('No suggestion of this period is known to have been deleted.')
      : wrap(
          `${gone.map(({ forgotten, record }) => `${forgotten} ${record.counts}`).join(', ')} of this period belong to deleted accounts. Whoever deletes their account takes what was suggested about them along. Only the number is kept.`
        ),
    ...(uncounted > 0
      ? [
          wrap(
            `${uncounted} applications that were sent in this period belong to accounts deleted before the app began to count. Whether a model suggested something about them is not known.`
          ),
        ]
      : []),
    wrap(
      'General interviews belong to the applicants, who can delete them, take them again or take them off an application. The company is not told about that, and so this file is not either: it has those the company can read today.'
    ),
    wrap('Interviews that are still under way are not in it.'),
    ...MODEL_USES.flatMap(({ title, record }) =>
      'none' in record ? [wrap(`${title}: nothing to list. ${record.none}`)] : []
    ),
    ...(Object.keys(NO_USE) as LlmPurpose[])
      // Stands in for the others and is no use of its own.
      .filter((purpose) => purpose !== 'default')
      .map((purpose) => wrap(`${LLM_PURPOSES[purpose]}: not in it. ${NO_USE[purpose]}`)),
  ]
}

/** The page about the company's settings as a text, with the names of the models. */
export function whatModelsDo(uses: UseInForce[], now: Date) {
  return blocks(
    heading('What AI models do for this company'),
    wrap(
      `Made from the settings of ${dayText(now)}. Other settings may have been in use earlier: models.csv says which models were.`
    ),
    ...(uses.some(({ model }) => model !== null)
      ? []
      : [wrap('No AI model is set up for anything that touches this company.')]),
    ...uses.flatMap((inForce) => {
      const { title, does, facts } = explainUse(inForce, { names: true })
      return [underline(title), wrap(does), ...facts.map(([label, text]) => item(label, text))]
    })
  )
}
