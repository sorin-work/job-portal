import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import Pagination from '~/components/pagination'
import type { SignedLine } from '~/components/project_start'
import { Card } from '~/components/ui'
import { AGREEMENT_KEEP_YEARS } from '@domain/project_start'

type Props = {
  project: { id: number; title: string }
  agreements: Array<
    SignedLine & { person: string; where: 'placed' | 'gone' | 'deleted'; onList: boolean }
  >
  meta: { currentPage: number; lastPage: number }
}

/** Everything that was signed for a project, whatever became of the place or the step. */
export default function Agreements({ project, agreements, meta }: Props) {
  const url = `/employer/projects/${project.id}/start`
  return (
    <AppLayout title={`Signed for ${project.title}`}>
      <Link href={url} className="text-sm break-words text-brand-700 hover:underline">
        Before the start of {project.title}
      </Link>
      <h1 className="mb-1 text-2xl font-semibold">Everything signed</h1>
      <p className="mb-6 text-sm text-slate-600">
        Each text as it was when it was signed. It stays when somebody leaves the project, when you
        change the text or take it off the list, and for {AGREEMENT_KEEP_YEARS} years after somebody
        deletes their account.
      </p>
      {agreements.length ? (
        <Card className="p-0!">
          <ul className="divide-y divide-slate-100 text-sm">
            {agreements.map((one) => (
              <li key={one.id} className="px-5 py-3">
                <p className="break-words">
                  <Link
                    href={`${url}/agreements/${one.id}`}
                    className="font-medium text-brand-700 underline"
                  >
                    {one.person}: {one.title}
                  </Link>
                </p>
                <p className="text-slate-600">
                  Version {one.version}, on {new Date(one.signedAt).toLocaleDateString()}
                  {one.where === 'gone' ? '. Has no place any more' : ''}
                  {one.where === 'deleted' ? '. Has deleted the account' : ''}
                  {one.onList ? '' : '. Not on the list any more'}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <p className="text-sm text-slate-600">Nothing was signed yet.</p>
      )}
      <Pagination
        currentPage={meta.currentPage}
        lastPage={meta.lastPage}
        href={(page) => `${url}/agreements?page=${page}`}
      />
    </AppLayout>
  )
}
