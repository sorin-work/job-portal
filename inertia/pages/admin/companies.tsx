import { Link, router } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import AdminNav from '~/components/admin_nav'
import Pagination from '~/components/pagination'
import { Button, Card, TextInput } from '~/components/ui'
import { HouseMark } from '~/components/house'
import { askReason } from '~/components/reason_prompt'

type Row = {
  id: number
  name: string
  slug: string
  isHouse: boolean
  suspended: boolean
  suspendedReason: string | null
  publishedJobs: number
  members: number
  createdAt: string
}

type Props = {
  q: string
  companies: Row[]
  meta: { currentPage: number; lastPage: number; total: number }
}

export default function AdminCompanies(props: Props) {
  const [q, setQ] = useState(props.q)

  function search(event: FormEvent) {
    event.preventDefault()
    router.get('/admin/companies', q ? { q } : {})
  }

  return (
    <AppLayout title="Companies" wide>
      <h1 className="mb-4 text-2xl font-semibold">Moderation</h1>
      <AdminNav />
      <form onSubmit={search} className="mb-4 flex max-w-md gap-2" role="search">
        <TextInput
          name="q"
          type="search"
          placeholder="Company name"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Button variant="secondary">Search</Button>
      </form>
      <Card className="p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">Company</th>
              <th className="px-4 py-3">Published</th>
              <th className="px-4 py-3">Members</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {props.companies.map((company) => (
              <tr key={company.id}>
                <td className="px-4 py-3">
                  <span className="font-medium">{company.name}</span>
                  <HouseMark company={company} />
                  {company.suspended ? (
                    <span className="block text-xs text-red-700">
                      Suspended: {company.suspendedReason}
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3">{company.publishedJobs}</td>
                <td className="px-4 py-3">
                  {company.members}
                  {company.isHouse ? ' and all admins' : ''}
                </td>
                <td className="px-4 py-3 text-right">
                  {company.isHouse ? (
                    <Link href="/admin/house" className="text-brand-700 hover:underline">
                      Settings
                    </Link>
                  ) : company.suspended ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => router.post(`/admin/companies/${company.id}/restore`)}
                    >
                      Lift suspension
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="danger"
                      onClick={() => {
                        const reason = askReason(
                          `Why suspend ${company.name}? Its owners get this by email.`
                        )
                        if (reason)
                          router.post(`/admin/companies/${company.id}/suspend`, { reason })
                      }}
                    >
                      Suspend
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Pagination
        currentPage={props.meta.currentPage}
        lastPage={props.meta.lastPage}
        href={(page) =>
          `/admin/companies?${new URLSearchParams({ ...(props.q ? { q: props.q } : {}), page: String(page) })}`
        }
      />
    </AppLayout>
  )
}
