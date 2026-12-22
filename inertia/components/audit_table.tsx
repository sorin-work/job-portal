import { ADMIN_HATS, type AdminHat } from '@domain/audit'

export type AuditEntry = {
  id: number
  at: string
  actor: string
  actorRole: string | null
  hat: AdminHat | null
  action: string
  description: string
  subject: string | null
  meta: Record<string, string | number | boolean | null>
  companyId: number | null
}

function metaText(meta: AuditEntry['meta']) {
  return Object.entries(meta)
    .map(([key, value]) => `${key}: ${value}`)
    .join(', ')
}

export default function AuditTable(props: { entries: AuditEntry[]; showCompany?: boolean }) {
  if (props.entries.length === 0) {
    return <p className="p-5 text-sm text-slate-600">Nothing recorded yet.</p>
  }
  return (
    <table className="w-full text-left text-sm">
      <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
        <tr>
          <th className="px-4 py-3">When</th>
          <th className="px-4 py-3">Who</th>
          <th className="px-4 py-3">What</th>
          <th className="px-4 py-3">Details</th>
          {props.showCompany ? <th className="px-4 py-3">Company</th> : null}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {props.entries.map((entry) => (
          <tr key={entry.id} className="align-top">
            <td className="px-4 py-2 whitespace-nowrap text-slate-600">
              {new Date(entry.at).toLocaleString()}
            </td>
            <td className="px-4 py-2">
              {entry.actor}
              {entry.hat ? (
                <span className="block text-xs text-slate-500">{ADMIN_HATS[entry.hat]}</span>
              ) : null}
            </td>
            <td className="px-4 py-2">
              {entry.description}
              {entry.subject ? (
                <span className="block text-xs text-slate-500">{entry.subject}</span>
              ) : null}
            </td>
            <td className="px-4 py-2 text-xs text-slate-600">{metaText(entry.meta)}</td>
            {props.showCompany ? <td className="px-4 py-2">{entry.companyId ?? ''}</td> : null}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
