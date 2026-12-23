import type { ReactNode } from 'react'
import { formatMonth } from '@domain/profile'

export type ShownLink = { url: string; confirmed: string | null }

/** Somebody else's address: shown in full, opened without telling it from where. */
export function OutsideLink({ url, children }: { url: string; children?: ReactNode }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow ugc"
      className="break-all text-brand-700 underline"
    >
      {children ?? url}
    </a>
  )
}

/** What "confirmed" means, in the same words for the candidate and the company. */
export const CONFIRMED_MEANS =
  'Confirmed means that the candidate signed in to this GitHub account in that month. It does not say who wrote the code there, or how good it is.'

/** The links on an application, for reading only. */
export default function ProfileLinks({ links }: { links: ShownLink[] }) {
  if (!links.length) return null
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-slate-700">Links</h3>
      <ul className="space-y-1 text-sm">
        {links.map(({ url, confirmed }) => (
          <li key={url}>
            <OutsideLink url={url} />
            <span className="text-slate-600">
              {confirmed ? ` (confirmed in ${formatMonth(confirmed)})` : ' (not checked)'}
            </span>
          </li>
        ))}
      </ul>
      {links.some((link) => link.confirmed) ? (
        <p className="mt-1 text-xs text-slate-500">{CONFIRMED_MEANS}</p>
      ) : null}
    </section>
  )
}
