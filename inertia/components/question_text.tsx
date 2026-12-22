import { Fragment } from 'react'

/** Text of a question: code between ``` on lines of its own, or between `. */
export default function QuestionText({ text }: { text: string }) {
  return (
    <>
      {text.split(/^\s*```[^`\n]*\n([\s\S]*?)\n\s*```\s*$/m).map((part, index) =>
        index % 2 ? (
          <code
            key={index}
            className="my-2 block overflow-x-auto rounded bg-slate-100 p-3 font-mono text-sm whitespace-pre"
          >
            {part}
          </code>
        ) : (
          <span key={index} className="whitespace-pre-line">
            {inline(part.trim())}
          </span>
        )
      )}
    </>
  )
}

function inline(text: string) {
  return text.split(/`([^`\n]+)`/).map((part, index) =>
    index % 2 ? (
      <code key={index} className="rounded bg-slate-100 px-1 font-mono text-[0.9em]">
        {part}
      </code>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    )
  )
}
