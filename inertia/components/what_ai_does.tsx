import { Link } from '@inertiajs/react'
import { Card } from '~/components/ui'

/** From explainUse() in app/presenters/auditor_presenter.ts, which has all the words. */
export type ExplainedUse = {
  key: string
  title: string
  does: string
  facts: Array<[label: string, text: string]>
}

/** What models do with a company's settings, one card for each use that is switched on. */
export function UseCards({ uses }: { uses: ExplainedUse[] }) {
  return (
    <div className="space-y-6">
      {uses.map((use) => (
        <Card key={use.key}>
          <h2 className="text-lg font-semibold">{use.title}</h2>
          <p className="mt-1 text-sm text-slate-800">{use.does}</p>
          <dl className="mt-4 space-y-3 text-sm">
            {use.facts.map(([label, text]) => (
              <div key={label}>
                <dt className="font-medium text-slate-700">{label}</dt>
                <dd className="break-words text-slate-800">{text}</dd>
              </div>
            ))}
          </dl>
        </Card>
      ))}
    </div>
  )
}

/** On the public page of a company. */
export function CompanyAiLink({ slug }: { slug: string }) {
  return (
    <p className="mt-8 text-sm">
      <Link href={`/companies/${slug}/ai`} className="text-brand-700 hover:underline">
        What AI does here with applications
      </Link>
    </p>
  )
}

/** Before an interview. In a tab of its own, so that choices on the page stay. */
export function AiBeforeInterview({ href, company }: { href: string | null; company: string }) {
  if (!href) return null
  return (
    <p className="mt-4 text-sm">
      <a
        href={href}
        target="_blank"
        rel="noopener"
        className="text-brand-700 underline-offset-2 hover:underline"
      >
        Everything AI models do at {company}, and how to object (opens in a new tab)
      </a>
    </p>
  )
}
