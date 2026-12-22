import { router } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import AdminNav from '~/components/admin_nav'
import AuditTable, { type AuditEntry } from '~/components/audit_table'
import Pagination from '~/components/pagination'
import { Button, Card, Select, TextInput } from '~/components/ui'

type Props = {
  filters: { action: string; actor: string; company: number | null; hat: string }
  actions: string[]
  entries: AuditEntry[]
  meta: { currentPage: number; lastPage: number; total: number }
}

function query(filters: Props['filters'], page = 1) {
  const params = new URLSearchParams()
  if (filters.action) params.set('action', filters.action)
  if (filters.actor) params.set('actor', filters.actor)
  if (filters.company) params.set('company', String(filters.company))
  if (filters.hat) params.set('hat', filters.hat)
  if (page > 1) params.set('page', String(page))
  const text = params.toString()
  return text ? `/admin/audit?${text}` : '/admin/audit'
}

export default function AdminAudit(props: Props) {
  const [filters, setFilters] = useState(props.filters)

  function submit(event: FormEvent) {
    event.preventDefault()
    router.get(query(filters))
  }

  return (
    <AppLayout title="Audit log" wide>
      <h1 className="mb-4 text-2xl font-semibold">Moderation</h1>
      <AdminNav />
      <form onSubmit={submit} className="mb-4 flex flex-wrap items-end gap-3">
        <Select
          name="action"
          aria-label="Action"
          className="w-56"
          value={filters.action}
          onChange={(e) => setFilters({ ...filters, action: e.target.value })}
        >
          <option value="">All actions</option>
          {props.actions.map((action) => (
            <option key={action}>{action}</option>
          ))}
        </Select>
        <TextInput
          name="actor"
          aria-label="Who"
          placeholder="Email"
          className="w-56"
          value={filters.actor}
          onChange={(e) => setFilters({ ...filters, actor: e.target.value })}
        />
        <TextInput
          name="company"
          aria-label="Company id"
          placeholder="Company id"
          type="number"
          className="w-32"
          value={filters.company ?? ''}
          onChange={(e) =>
            setFilters({ ...filters, company: e.target.value ? Number(e.target.value) : null })
          }
        />
        <Select
          name="hat"
          aria-label="What admins did"
          className="w-56"
          value={filters.hat}
          onChange={(e) => setFilters({ ...filters, hat: e.target.value })}
        >
          <option value="">Everybody</option>
          <option value="moderation">Admins, as admins</option>
          <option value="hiring">Admins, for our own company</option>
        </Select>
        <Button variant="secondary">Filter</Button>
        <span className="text-sm text-slate-500">{props.meta.total} entries</span>
      </form>
      <Card className="p-0">
        <AuditTable entries={props.entries} showCompany />
      </Card>
      <Pagination
        currentPage={props.meta.currentPage}
        lastPage={props.meta.lastPage}
        href={(page) => query(props.filters, page)}
      />
    </AppLayout>
  )
}
