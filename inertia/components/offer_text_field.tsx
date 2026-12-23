import { useRef } from 'react'
import { Field, TextArea } from '~/components/ui'
import {
  OFFER_LIMITS,
  OFFER_PLACEHOLDERS,
  placeholderProblem,
  type OfferPlaceholder,
} from '@domain/offer'

/** The text of an offer or a template, with buttons for what can be filled in. */
export default function OfferTextField(props: {
  value: string
  onChange: (value: string) => void
  error?: string
}) {
  const { value, onChange } = props
  const area = useRef<HTMLTextAreaElement>(null)
  const problem = props.error ?? placeholderProblem(value) ?? undefined

  function insert(name: OfferPlaceholder) {
    const field = area.current
    const at = field?.selectionStart ?? value.length
    const to = field?.selectionEnd ?? at
    const text = `{{${name}}}`
    onChange(value.slice(0, at) + text + value.slice(to))
    requestAnimationFrame(() => {
      field?.focus()
      field?.setSelectionRange(at + text.length, at + text.length)
    })
  }

  return (
    <div className="space-y-3">
      <Field
        label="Text"
        name="body"
        error={problem}
        hint="Markdown: ## for a heading, - for a list, ** around bold text."
      >
        <TextArea
          ref={area}
          name="body"
          rows={18}
          maxLength={OFFER_LIMITS.text}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-describedby={problem ? 'body-error' : undefined}
          required
        />
      </Field>
      <div>
        <p className="mb-2 text-xs text-slate-500">
          These are filled in when the offer is sent. Press one to put it into the text.
        </p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(OFFER_PLACEHOLDERS) as OfferPlaceholder[]).map((name) => (
            <button
              key={name}
              type="button"
              title={OFFER_PLACEHOLDERS[name]}
              aria-label={`Insert: ${OFFER_PLACEHOLDERS[name]}`}
              className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-700 hover:bg-slate-50"
              onClick={() => insert(name)}
            >
              {`{{${name}}}`}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
