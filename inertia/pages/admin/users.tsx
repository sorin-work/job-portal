import { router } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import AdminNav from '~/components/admin_nav'
import Pagination from '~/components/pagination'
import { Button, Card, Select, TextInput } from '~/components/ui'

type Props = {
  filters: { q: string; role: string }
  users: Array<{
    id: number
    email: string
    fullName: string
    role: string
    verified: boolean
    createdAt: string
  }>
  meta: { currentPage: number; lastPage: number; total: number }
}

function href(filters: Props['filters'], page = 1) {
  const params = new URLSearchParams()
  if (filters.q) params.set('q', filters.q)
  if (filters.role) params.set('role', filters.role)
  if (page > 1) params.set('page', String(page))
  const text = params.toString()
  return text ? `/admin/users?${text}` : '/admin/users'
}

export default function AdminUsers(props: Props) {
  const [filters, setFilters] = useState(props.filters)

  function submit(event: FormEvent) {
    event.preventDefault()
    router.get(href(filters))
  }

  return (
    <AppLayout title="Accounts" wide>
      <h1 className="mb-4 text-2xl font-semibold">Moderation</h1>
      <AdminNav />
      <form onSubmit={submit} className="mb-4 flex flex-wrap gap-3" role="search">
        <TextInput
          name="q"
          type="search"
          aria-label="Name or email"
          placeholder="Name or email"
          className="w-64"
          value={filters.q}
          onChange={(e) => setFilters({ ...filters, q: e.target.value })}
        />
        <Select
          name="role"
          aria-label="Role"
          className="w-40"
          value={filters.role}
          onChange={(e) => setFilters({ ...filters, role: e.target.value })}
        >
          <option value="">All roles</option>
          <option value="candidate">Candidates</option>
          <option value="employer">Employers</option>
          <option value="admin">Admins</option>
        </Select>
        <Button variant="secondary">Search</Button>
        <span className="self-center text-sm text-slate-500">{props.meta.total} accounts</span>
      </form>
      <Card className="p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Since</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {props.users.map((user) => (
              <tr key={user.id}>
                <td className="px-4 py-2">{user.fullName}</td>
                <td className="px-4 py-2">
                  {user.email}
                  {user.verified ? null : (
                    <span className="ml-2 text-xs text-amber-700">not confirmed</span>
                  )}
                </td>
                <td className="px-4 py-2 capitalize">{user.role}</td>
                <td className="px-4 py-2 text-slate-600">
                  {new Date(user.createdAt).toLocaleDateString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Pagination
        currentPage={props.meta.currentPage}
        lastPage={props.meta.lastPage}
        href={(page) => href(props.filters, page)}
      />
    </AppLayout>
  )
}
