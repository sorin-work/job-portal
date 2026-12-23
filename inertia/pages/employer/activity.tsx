import AppLayout from '~/layouts/app_layout'
import AuditTable, { type AuditEntry } from '~/components/audit_table'
import Pagination from '~/components/pagination'
import { Card } from '~/components/ui'

type Props = {
  entries: AuditEntry[]
  meta: { currentPage: number; lastPage: number }
  isPart: boolean
}

export default function Activity(props: Props) {
  return (
    <AppLayout title="Activity" wide>
      <h1 className="mb-2 text-2xl font-semibold">Activity</h1>
      <p className="mb-6 text-sm text-slate-600">
        {props.isPart
          ? 'What your team and the moderators did with the adverts and applicants you see.'
          : 'Everything your team and the moderators did in this company.'}{' '}
        Entries cannot be changed or removed.
      </p>
      <Card className="p-0">
        <AuditTable entries={props.entries} />
      </Card>
      <Pagination
        currentPage={props.meta.currentPage}
        lastPage={props.meta.lastPage}
        href={(page) => `/employer/activity?page=${page}`}
      />
    </AppLayout>
  )
}
