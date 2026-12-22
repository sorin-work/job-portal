import { useRef, type KeyboardEvent } from 'react'
import { cx } from '~/components/ui'

const INDENT: Record<string, string> = { python: '    ' }

/**
 * Types text as if it came from the keyboard, so that undo still works. The
 * old command is the only way to do that; without it the text goes in anyway.
 */
function type(box: HTMLTextAreaElement, text: string) {
  if (!document.execCommand('insertText', false, text)) {
    box.setRangeText(text, box.selectionStart, box.selectionEnd, 'end')
    box.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

/**
 * A text box for code: line numbers, Tab indents, a new line starts where the
 * last one did. No colours, but it works with a screen reader, on a phone and
 * with every browser's own undo, and it needs no library. Escape and then Tab
 * leaves the box, for people without a mouse.
 */
export default function CodeEditor(props: {
  id: string
  label: string
  language: string
  value: string
  onChange: (value: string) => void
  readOnly?: boolean
  maxLength?: number
  rows?: number
}) {
  const { value, onChange, readOnly } = props
  const numbers = useRef<HTMLPreElement>(null)
  const leaving = useRef(false)
  const indent = INDENT[props.language] ?? '  '
  const lines = value.split('\n').length

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    const box = event.currentTarget
    if (event.key === 'Escape') {
      leaving.current = true
      return
    }
    const leaves = leaving.current
    if (event.key !== 'Shift') leaving.current = false
    if (readOnly || event.ctrlKey || event.metaKey || event.altKey) return
    // Enter while composing a character belongs to the input method.
    if (event.nativeEvent.isComposing) return

    const { selectionStart, selectionEnd } = box
    const lineStart = value.lastIndexOf('\n', selectionStart - 1) + 1

    if (event.key === 'Tab' && !leaves) {
      event.preventDefault()
      const selected = value.slice(selectionStart, selectionEnd)
      if (!event.shiftKey && !selected.includes('\n')) {
        type(box, indent)
        return
      }
      const block = value.slice(lineStart, selectionEnd)
      const changed = block
        .split('\n')
        .map((line) => {
          if (!event.shiftKey) return line ? indent + line : line
          const spaces = /^ */.exec(line)![0].length
          return line.startsWith('\t') ? line.slice(1) : line.slice(Math.min(spaces, indent.length))
        })
        .join('\n')
      if (changed === block) return
      box.setSelectionRange(lineStart, selectionEnd)
      type(box, changed)
      if (selected.includes('\n')) box.setSelectionRange(lineStart, lineStart + changed.length)
      else {
        const place = Math.max(lineStart, selectionStart - (block.length - changed.length))
        box.setSelectionRange(place, place)
      }
    } else if (event.key === 'Enter' && !event.shiftKey) {
      const line = value.slice(lineStart, selectionStart)
      const before = /^[ \t]*/.exec(line)![0]
      const deeper = /[{([:]\s*$/.test(line) ? indent : ''
      if (!before && !deeper) return
      event.preventDefault()
      type(box, `\n${before}${deeper}`)
    }
  }

  return (
    <div>
      <label htmlFor={props.id} className="mb-1 block text-sm font-medium text-slate-700">
        {props.label}
      </label>
      <div className="flex overflow-hidden rounded-md border border-slate-300 bg-white font-mono text-sm leading-5 shadow-sm focus-within:border-brand-600 focus-within:ring-1 focus-within:ring-brand-600">
        <pre
          ref={numbers}
          aria-hidden="true"
          className="max-h-[70vh] overflow-hidden border-r border-slate-200 bg-slate-50 px-2 py-2 text-right text-slate-400 select-none"
        >
          {Array.from({ length: lines }, (_, index) => index + 1).join('\n')}
          {'\n\n'}
        </pre>
        <textarea
          id={props.id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          onScroll={(event) => {
            if (numbers.current) numbers.current.scrollTop = event.currentTarget.scrollTop
          }}
          readOnly={readOnly}
          maxLength={props.maxLength}
          rows={props.rows ?? 22}
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          aria-describedby={`${props.id}-hint`}
          className={cx(
            'block max-h-[70vh] min-w-0 flex-1 resize-none overflow-auto px-3 py-2 whitespace-pre outline-none',
            readOnly && 'bg-slate-50 text-slate-600'
          )}
        />
      </div>
      <p id={`${props.id}-hint`} className="mt-1 text-xs text-slate-500">
        Tab indents. To leave the box with the keyboard, press Escape and then Tab.
      </p>
    </div>
  )
}

/** Code to read. */
export function CodeBlock({ code, label }: { code: string; label: string }) {
  return (
    <pre
      tabIndex={0}
      role="region"
      aria-label={label}
      className="max-h-[70vh] overflow-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-sm leading-5 text-slate-900"
    >
      {code || ' '}
    </pre>
  )
}
