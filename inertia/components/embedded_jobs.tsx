import { Link } from '@inertiajs/react'
import { useEffect, useRef, useState } from 'react'
import { Button, Card } from '~/components/ui'
import { APPLICATION_SOURCES, heightIn, type ApplicationSource } from '@domain/embedded_jobs'

/** The open jobs on the company's own site, and who came from there. */

/** On the company page. */
export function EmbeddedJobsLink() {
  return (
    <Link href="/employer/embed" className="hover:underline">
      Jobs on your own site
    </Link>
  )
}

/** Code to copy. Selected by a click, in case the browser does not let us copy. */
export function CopyCode(props: { code: string; label: string; rows: number }) {
  const { code, label, rows } = props
  const field = useRef<HTMLTextAreaElement>(null)
  const [copied, setCopied] = useState<string | null>(null)

  async function copy() {
    field.current?.select()
    try {
      await navigator.clipboard.writeText(code)
      setCopied(code)
    } catch {
      setCopied(null)
    }
  }

  return (
    <div className="space-y-2">
      <textarea
        ref={field}
        readOnly
        rows={rows}
        value={code}
        aria-label={label}
        spellCheck={false}
        onFocus={(e) => e.target.select()}
        className="block w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs break-words"
      />
      <Button type="button" variant="secondary" onClick={copy}>
        {/* Another version of the code is not the one that was copied. */}
        <span aria-live="polite">{copied === code ? 'Copied' : 'Copy'}</span>
      </Button>
    </div>
  )
}

/** The page that visitors of the other site get, as high as its list is. */
export function ListPreview({ path }: { path: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(200)

  useEffect(() => {
    function listen(event: MessageEvent) {
      if (event.source !== frame.current?.contentWindow) return
      const wanted = heightIn(event.data)
      if (wanted !== null) setHeight(wanted)
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [])

  return (
    <iframe
      ref={frame}
      src={path}
      title="Preview of your open jobs"
      style={{ height }}
      className="block w-full border border-slate-200"
    />
  )
}

/** On the application form, for somebody who came from the company's site. */
export function FormSource(props: {
  company: string
  asked: boolean
  value: boolean
  onChange: (value: boolean) => void
}) {
  if (!props.asked) return null
  return (
    <Card>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={props.value}
          aria-describedby="from-site-text"
          onChange={(e) => props.onChange(e.target.checked)}
        />
        <span>Tell {props.company} that I came from their own site</span>
      </label>
      <p id="from-site-text" className="mt-1 pl-6 text-xs text-slate-500">
        It is then shown on your application, so that they know where people find their adverts. It
        has no part in how you are compared with others.
      </p>
    </Card>
  )
}

/** On the candidate's own application. */
export function OwnSource(props: { source: ApplicationSource | null; company: string }) {
  if (props.source !== 'company_site') return null
  return (
    <p className="text-sm text-slate-600">
      {props.company} sees that you came from their own site.
    </p>
  )
}

/** On the application, for the company; a line of the list with the contact details. */
export function SourceLine({ source }: { source: ApplicationSource | null }) {
  if (!source) return null
  return (
    <div>
      <dt className="text-slate-500">Came from</dt>
      <dd>{APPLICATION_SOURCES[source]}</dd>
    </div>
  )
}
