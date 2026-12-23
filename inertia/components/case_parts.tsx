import { NOT_ENOUGH, TOPIC_GAPS, scoreText, type TopicScore } from '@domain/scorecard'
import { LEVEL_MEANINGS, type DocumentKind } from '@domain/written_case'

export type CaseFile = { name: string; size: number; url: string }
export type ShownDocument = {
  id: number
  title: string
  kind: DocumentKind
  body: string | null
  file: CaseFile | null
}

const sizeText = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`

/** A PDF is downloaded and never shown inside a page of this site. */
export function FileLink({ file }: { file: CaseFile }) {
  return (
    <a href={file.url} download className="font-medium break-all text-brand-700 underline">
      {file.name} ({sizeText(file.size)})
    </a>
  )
}

export const levelText = (level: number | null) =>
  level === null ? NOT_ENOUGH : `${scoreText(level)}: ${LEVEL_MEANINGS[level as 1]}`

export function TaskText({ html }: { html: string }) {
  return (
    <div
      className="prose-job space-y-3 text-sm text-slate-800"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

export function Documents({ documents }: { documents: ShownDocument[] }) {
  if (documents.length === 0) return null
  return (
    <div className="mt-4 space-y-3 border-t border-slate-200 pt-4">
      <h3 className="text-sm font-semibold">To read</h3>
      {documents.map((document) => (
        <div key={document.id} className="text-sm">
          {document.file ? (
            <p>
              {document.title}: <FileLink file={document.file} />
            </p>
          ) : (
            <details>
              <summary className="cursor-pointer font-medium text-slate-800">
                {document.title}
              </summary>
              <p className="mt-2 max-h-96 overflow-auto rounded-md bg-slate-50 p-3 break-words whitespace-pre-line text-slate-800">
                {document.body}
              </p>
            </details>
          )}
        </div>
      ))}
    </div>
  )
}

/** What a model suggests for one point, with what it rests on. */
export function SuggestionText({ suggestion }: { suggestion: TopicScore }) {
  return (
    <>
      <p className="text-sm text-slate-600">
        The AI model suggested: {levelText(suggestion.score)}
      </p>
      {suggestion.gap ? (
        <p className="mt-1 text-sm text-slate-600">{TOPIC_GAPS[suggestion.gap]}</p>
      ) : null}
      {suggestion.reason ? (
        <p className="mt-1 text-sm break-words text-slate-700">{suggestion.reason}</p>
      ) : null}
      {suggestion.quotes.length ? (
        <ul className="mt-2 space-y-2" aria-label="Quotes from the answer">
          {suggestion.quotes.map((quote) => (
            <li key={quote}>
              <blockquote className="border-l-2 border-brand-600 pl-3 text-sm break-words text-slate-800">
                “{quote}”
              </blockquote>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}
