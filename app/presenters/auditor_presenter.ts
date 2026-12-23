import type { UseInForce } from '#services/auditor/sources'
import type { ModelUse } from '#services/auditor/types'

const ROWS: Array<[keyof ModelUse['explains'], string]> = [
  ['gets', 'What it gets'],
  ['notGets', 'What it does not get'],
  ['suggests', 'What it may suggest'],
  ['decides', 'Who decides'],
  ['told', 'Where applicants are told'],
  ['object', 'How to object'],
]

/**
 * A use of a model in words, the same for the company, for everybody and for
 * the file. `names` adds the name of the model, which only the company gets.
 */
export function explainUse({ use, model, own }: UseInForce, options: { names: boolean }) {
  const name = options.names && model ? `: ${model}` : ''
  const whose = own ? 'One the company has chosen itself' : 'The one this site is set up with'
  const facts: Array<[string, string]> = ROWS.map(([key, label]) => [label, use.explains[key]])
  return {
    key: use.key,
    title: use.title,
    does: use.explains.does,
    facts: [
      ...(model === null
        ? []
        : [
            [
              'Which model',
              `${whose}${name}. It may be run by another company.${own && use.exceptOwn ? ` ${use.exceptOwn}` : ''}`,
            ] as [string, string],
          ]),
      ...facts,
    ],
  }
}

export type ExplainedUse = ReturnType<typeof explainUse>
